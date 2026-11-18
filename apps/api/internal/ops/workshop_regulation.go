package ops

// workshop_regulation.go — Regulação (interno): o gestor vê o que a oficina propôs por apontamento,
// aceita ou recusa item a item, confirma a regulação (→ Em execução) ou pede recotação (→ volta ao
// diagnóstico, com a mensagem para a oficina). Só existe na fase "Ag. Regulação".
//
// Decisões (a evidência traz só os rótulos):
//   - "Aceitar todos" aceita os itens sem decisão; o que já foi recusado de propósito continua recusado.
//   - "Confirmar regulação" exige que todo item vigente tenha decisão (aceito ou recusado).
//   - Recotação de itens específicos mantém aceitos os itens idênticos quando a oficina reenvia; a de
//     orçamento inteiro zera as decisões.
//   - Na regulação de um complementar não há recotação: o gestor aceita/recusa e confirma.

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// regulationTx trava a O.S., confere a fase de regulação e roda fn.
func (s *Service) regulationTx(ctx context.Context, scope kxdb.Scope, orderID string, fn func(tx pgx.Tx, id string) error) (WorkshopInternalView, error) {
	id, err := parseID(orderID)
	if err != nil {
		return WorkshopInternalView{}, err
	}
	var out WorkshopInternalView
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		step, err := lockWorkshopOrder(ctx, tx, id)
		if err != nil {
			return err
		}
		if step == "cancelled" || step == "completed" {
			return friendly(stepClosedMessage(step))
		}
		phase, _, err := workshopPhaseOf(ctx, tx, id)
		if err != nil {
			return err
		}
		if phase != phaseRegulation {
			return errWrongPhase("A regulação só acontece depois que a oficina envia o diagnóstico (fase Ag. Regulação).")
		}
		if err := fn(tx, id); err != nil {
			return err
		}
		out, err = s.workshopViewTx(ctx, tx, id)
		return err
	})
	return out, err
}

const decidedBy = `(select x.id from users x where x.id = $4::uuid)`

// SetRegulationDecision — PUT /service-orders/{id}/regulation/items/{itemId}: decision accepted | refused | pending.
func (s *Service) SetRegulationDecision(ctx context.Context, scope kxdb.Scope, orderID, itemID, decision, reason string) (WorkshopInternalView, error) {
	if decision != "accepted" && decision != "refused" && decision != "pending" {
		return WorkshopInternalView{}, friendly("Decisão inválida. Use accepted, refused ou pending.")
	}
	reason, err := cleanText(reason, "o motivo", wsMaxLongText, false)
	if err != nil {
		return WorkshopInternalView{}, err
	}
	iid, err := parseID(itemID)
	if err != nil {
		return WorkshopInternalView{}, err
	}
	return s.regulationTx(ctx, scope, orderID, func(tx pgx.Tx, id string) error {
		var desc string
		err := tx.QueryRow(ctx, `select description from workshop_quote_items where id = $1::uuid and service_order_id = $2::uuid and superseded_at is null for update`,
			iid, id).Scan(&desc)
		if err != nil {
			return mapNoRows(err)
		}
		if decision == "pending" {
			_, err = tx.Exec(ctx, `update workshop_quote_items set decision = 'pending', decision_reason = null, decided_by = null, decided_at = null where id = $1::uuid`, iid)
		} else {
			_, err = tx.Exec(ctx, `update workshop_quote_items set decision = $2, decision_reason = nullif($3,''), decided_by = `+decidedBy+`, decided_at = now() where id = $1::uuid`,
				iid, decision, reason, scope.UserID.String())
		}
		if err != nil {
			return mapWriteError(err)
		}
		label := map[string]string{"accepted": "aceito", "refused": "recusado", "pending": "sem decisão"}[decision]
		return insertHistory(ctx, tx, scope, id, "", "regulation_item", "", decision, "Item "+label+": "+desc)
	})
}

// AcceptAllRegulation — POST /service-orders/{id}/regulation/accept-all.
func (s *Service) AcceptAllRegulation(ctx context.Context, scope kxdb.Scope, orderID string) (WorkshopInternalView, error) {
	return s.regulationTx(ctx, scope, orderID, func(tx pgx.Tx, id string) error {
		tag, err := tx.Exec(ctx, `update workshop_quote_items set decision = 'accepted', decided_by = (select x.id from users x where x.id = $2::uuid), decided_at = now()
		                           where service_order_id = $1::uuid and superseded_at is null and decision = 'pending'`, id, scope.UserID.String())
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return nil
		}
		return insertHistory(ctx, tx, scope, id, "", "regulation_item", "", "accepted", fmt.Sprintf("Aceitar todos (%d itens)", tag.RowsAffected()))
	})
}

// ConfirmRegulation — POST /service-orders/{id}/regulation/confirm → Em execução.
func (s *Service) ConfirmRegulation(ctx context.Context, scope kxdb.Scope, orderID string) (WorkshopInternalView, error) {
	return s.regulationTx(ctx, scope, orderID, func(tx pgx.Tx, id string) error {
		var pending int
		if err := tx.QueryRow(ctx, `select count(*)::int from workshop_quote_items where service_order_id = $1::uuid and superseded_at is null and decision <> 'accepted' and decision <> 'refused'`, id).Scan(&pending); err != nil {
			return err
		}
		if pending > 0 {
			return &wsError{Status: 400, Code: "pending_items", Msg: fmt.Sprintf("Decida todos os itens antes de confirmar a regulação (%d sem decisão).", pending),
				Extra: map[string]any{"pending_items": pending}}
		}
		if _, err := tx.Exec(ctx, `update service_order_workshop set regulation_is_complementary = false where service_order_id = $1::uuid`, id); err != nil {
			return mapWriteError(err)
		}
		return setWorkshopPhase(ctx, tx, scope, id, phaseExecution, "Regulação confirmada")
	})
}

// RequoteInput é o corpo de POST /regulation/requote.
type RequoteInput struct {
	Scope   string   `json:"scope"` // all | items
	ItemIDs []string `json:"item_ids"`
	Message string   `json:"message"`
}

// RequestRequote — recotação: a O.S. volta ao diagnóstico e a oficina vê a mensagem.
func (s *Service) RequestRequote(ctx context.Context, scope kxdb.Scope, orderID string, in RequoteInput) (WorkshopInternalView, error) {
	if in.Scope != "all" && in.Scope != "items" {
		return WorkshopInternalView{}, friendly("Escolha Recotar orçamento inteiro ou Recotar itens específicos.")
	}
	msg, err := cleanText(in.Message, "a mensagem para a oficina", wsMaxLongText, true)
	if err != nil {
		return WorkshopInternalView{}, err
	}
	ids := []string{}
	if in.Scope == "items" {
		if len(in.ItemIDs) == 0 || len(in.ItemIDs) > 200 {
			return WorkshopInternalView{}, friendly("Escolha os itens que a oficina deve recotar.")
		}
		for _, raw := range in.ItemIDs {
			id, err := parseID(raw)
			if err != nil {
				return WorkshopInternalView{}, friendly("Item inválido na lista de recotação.")
			}
			ids = append(ids, id)
		}
	}
	return s.regulationTx(ctx, scope, orderID, func(tx pgx.Tx, id string) error {
		var comp bool
		if err := tx.QueryRow(ctx, `select regulation_is_complementary from service_order_workshop where service_order_id = $1::uuid`, id).Scan(&comp); err != nil {
			return err
		}
		if comp {
			return friendly("Para o orçamento complementar, aceite ou recuse os itens e confirme a regulação.")
		}
		if in.Scope == "all" {
			if _, err := tx.Exec(ctx, `update workshop_quote_items set decision = 'requote', decision_reason = null, decided_by = null, decided_at = null
			                            where service_order_id = $1::uuid and superseded_at is null`, id); err != nil {
				return mapWriteError(err)
			}
		} else {
			var found int
			if err := tx.QueryRow(ctx, `select count(*)::int from workshop_quote_items where service_order_id = $1::uuid and superseded_at is null and id = any($2::uuid[])`,
				id, ids).Scan(&found); err != nil {
				return err
			}
			if found != len(uniqueWorkshopStrings(ids)) {
				return friendly("Um dos itens não pertence a esta O.S.")
			}
			if _, err := tx.Exec(ctx, `update workshop_quote_items set decision = 'requote', decision_reason = null, decided_by = null, decided_at = null
			                            where service_order_id = $1::uuid and superseded_at is null and id = any($2::uuid[])`, id, ids); err != nil {
				return mapWriteError(err)
			}
		}
		if _, err := tx.Exec(ctx, `update service_order_workshop set quote_request = $2, quote_request_message = $3, quote_request_at = now(), draft = null, draft_updated_at = null
		                            where service_order_id = $1::uuid`, id, in.Scope, msg); err != nil {
			return mapWriteError(err)
		}
		label := map[string]string{"all": "orçamento inteiro", "items": "itens específicos"}[in.Scope]
		return setWorkshopPhase(ctx, tx, scope, id, phaseDiagnostic, "Recotação pedida: "+label)
	})
}

func uniqueWorkshopStrings(in []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(in))
	for _, s := range in {
		if !seen[s] {
			seen[s] = true
			out = append(out, s)
		}
	}
	return out
}

func mapNoRows(err error) error {
	if err == pgx.ErrNoRows {
		return ErrNotFound
	}
	return mapWriteError(err)
}
