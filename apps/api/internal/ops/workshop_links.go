package ops

// workshop_links.go — o link da oficina por O.S. (service_order_links, 0050): gerar, reenviar (gera
// outro e cancela o anterior), cancelar, consultar a situação do envio e resolver o token na rota
// pública. O token só aparece na resposta de gerar/reenviar; o banco guarda o hash.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// wsLink é o link já resolvido na rota pública.
type wsLink struct {
	ID       string
	TenantID uuid.UUID
	OrderID  string
}

var errModuleOff = &wsError{Status: http.StatusForbidden, Code: "module_disabled",
	Msg: "A função «Links e portais externos» está desligada pela Central de controle desta empresa."}

// resolveWorkshopLink acha o link pelo hash do token. Inexistente, vencido, cancelado, de O.S. cancelada ou
// com o módulo desligado: sempre ErrNotFound (a resposta não revela qual).
func (s *Service) resolveWorkshopLink(ctx context.Context, token string) (wsLink, error) {
	if !workshopTokenShapeOK(token) {
		return wsLink{}, ErrNotFound
	}
	var l wsLink
	err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `
			select l.id::text, l.tenant_id, l.service_order_id::text
			  from service_order_links l join service_orders o on o.id = l.service_order_id
			 where l.token_hash = $1 and l.cancelled_at is null and l.expires_at > now() and o.step <> 'cancelled'`,
			workshopTokenHash(token)).Scan(&l.ID, &l.TenantID, &l.OrderID)
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return wsLink{}, ErrNotFound
	}
	if err != nil {
		return wsLink{}, err
	}
	on, err := s.workshopEnabled(ctx, l.TenantID)
	if err != nil {
		return wsLink{}, wsUnavailable("Não foi possível conferir a política da empresa. Tente de novo em instantes.")
	}
	if !on {
		return wsLink{}, ErrNotFound
	}
	return l, nil
}

// withWorkshopLink resolve o token e roda fn numa transação com a RLS da empresa do link. A O.S. vem
// do link, nunca do cliente.
func (s *Service) withWorkshopLink(ctx context.Context, token string, fn func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error) error {
	l, err := s.resolveWorkshopLink(ctx, token)
	if err != nil {
		return err
	}
	scope := kxdb.Scope{TenantID: l.TenantID}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		// link migrado do token antigo (0050) ainda não tem o estado do fluxo: nasce no diagnóstico
		if _, err := ensureWorkshopRow(ctx, tx, scope, l.OrderID); err != nil {
			return err
		}
		var hasFlow bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from service_order_workshop where service_order_id = $1::uuid)`, l.OrderID).Scan(&hasFlow); err != nil {
			return err
		}
		if !hasFlow {
			return ErrNotFound // O.S. encerrada fora do fluxo: o link antigo não abre
		}
		return fn(tx, l, scope)
	})
}

// ---------------------------------------------------------------------------------
// Visões internas

// WorkshopLinkView é um link como a equipe o vê: nunca traz o token, só os 4 últimos caracteres.
type WorkshopLinkView struct {
	ID              string   `json:"id"`
	Status          string   `json:"status"` // active | expired | cancelled
	TokenLast4      string   `json:"token_last4"`
	WorkshopID      string   `json:"workshop_id,omitempty"`
	WorkshopName    string   `json:"workshop_name,omitempty"`
	RecipientEmails []string `json:"recipient_emails"`
	ExpiresAt       string   `json:"expires_at"`
	CreatedAt       string   `json:"created_at"`
	SentAt          string   `json:"sent_at,omitempty"`
	FirstOpenedAt   string   `json:"first_opened_at,omitempty"`
	AnsweredAt      string   `json:"answered_at,omitempty"`
	CancelledAt     string   `json:"cancelled_at,omitempty"`
}

// WorkshopLinkRow é uma linha da tabela OFICINA | STATUS | ENVIADO EM | RESPONDIDO EM.
type WorkshopLinkRow struct {
	LinkID       string `json:"link_id"`
	WorkshopName string `json:"workshop_name"`
	Status       string `json:"status"`
	StatusLabel  string `json:"status_label"`
	TokenLast4   string `json:"token_last4"`
	CreatedAt    string `json:"created_at"`
	SentAt       string `json:"sent_at,omitempty"`
	AnsweredAt   string `json:"answered_at,omitempty"`
}

// WorkshopLinkSituation é a resposta de GET /service-orders/{id}/workshop-link.
type WorkshopLinkSituation struct {
	ServiceOrderID string            `json:"service_order_id"`
	WorkshopID     string            `json:"workshop_id,omitempty"`
	WorkshopName   string            `json:"workshop_name,omitempty"`
	Phase          string            `json:"phase,omitempty"`
	PhaseLabel     string            `json:"phase_label,omitempty"`
	Headline       string            `json:"headline"`
	Subline        string            `json:"subline"`
	Current        *WorkshopLinkView `json:"current"`
	Rows           []WorkshopLinkRow `json:"rows"`
}

// WorkshopEmailResult diz o que aconteceu com o e-mail do link.
type WorkshopEmailResult struct {
	Requested     bool     `json:"requested"`
	SentTo        []string `json:"sent_to"`
	SkippedReason string   `json:"skipped_reason,omitempty"`
}

// IssuedWorkshopLink é a resposta de gerar/reenviar: a ÚNICA vez em que o link completo aparece.
type IssuedWorkshopLink struct {
	Link  WorkshopLinkView    `json:"link"`
	Token string              `json:"token"`
	Path  string              `json:"path"`
	URL   string              `json:"url"`
	Email WorkshopEmailResult `json:"email"`
}

// IssueWorkshopLinkInput é o corpo de gerar/reenviar o link.
type IssueWorkshopLinkInput struct {
	ServiceCenterID string    `json:"service_center_id"`
	Emails          *[]string `json:"emails"`
	ExpiresInDays   *int      `json:"expires_in_days"`
	SendEmail       *bool     `json:"send_email"`
}

func linkStatus(cancelled *time.Time, expires time.Time) string {
	switch {
	case cancelled != nil:
		return "cancelled"
	case !expires.After(time.Now()):
		return "expired"
	}
	return "active"
}

func linkStatusLabel(status string, firstOpened, answered *time.Time, phase string, executed int) string {
	switch {
	case status == "cancelled":
		return "Link cancelado"
	case status == "expired":
		return "Link vencido"
	case firstOpened == nil:
		return "Aguardando primeira interação"
	case answered == nil:
		return "Aguardando resposta da oficina..."
	case phase == phaseExecution && executed == 0:
		return "Aguardando oficina iniciar o serviço"
	}
	return workshopPhaseLabel(phase)
}

const linkSelect = `
	select l.id::text, l.token_last4, coalesce(l.service_center_id::text,''), coalesce(sc.name,''), l.recipient_emails,
	       l.expires_at, l.created_at, l.sent_at, l.first_opened_at, l.answered_at, l.cancelled_at
	  from service_order_links l left join service_centers sc on sc.id = l.service_center_id`

func scanLink(row pgx.Row) (WorkshopLinkView, *time.Time, *time.Time, *time.Time, error) {
	var (
		v                                 WorkshopLinkView
		expires, created                  time.Time
		sent, opened, answered, cancelled *time.Time
	)
	if err := row.Scan(&v.ID, &v.TokenLast4, &v.WorkshopID, &v.WorkshopName, &v.RecipientEmails,
		&expires, &created, &sent, &opened, &answered, &cancelled); err != nil {
		return v, nil, nil, nil, err
	}
	if v.RecipientEmails == nil {
		v.RecipientEmails = []string{}
	}
	v.Status = linkStatus(cancelled, expires)
	v.ExpiresAt = expires.UTC().Format(time.RFC3339)
	v.CreatedAt = created.UTC().Format(time.RFC3339)
	v.SentAt, v.FirstOpenedAt, v.AnsweredAt, v.CancelledAt = tsText(sent), tsText(opened), tsText(answered), tsText(cancelled)
	return v, opened, answered, cancelled, nil
}

func loadLinkSituation(ctx context.Context, tx pgx.Tx, orderID string) (WorkshopLinkSituation, error) {
	out := WorkshopLinkSituation{ServiceOrderID: orderID, Rows: []WorkshopLinkRow{}}
	var workshopID, workshopName string
	if err := tx.QueryRow(ctx, `select coalesce(o.workshop_id::text,''), coalesce(sc.name,'')
	                              from service_orders o left join service_centers sc on sc.id = o.workshop_id
	                             where o.id = $1::uuid`, orderID).Scan(&workshopID, &workshopName); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return out, ErrNotFound
		}
		return out, err
	}
	out.WorkshopID, out.WorkshopName = workshopID, workshopName
	var phase string
	var executed int
	err := tx.QueryRow(ctx, `select w.phase, (select count(*) from workshop_quote_items i where i.service_order_id = w.service_order_id
	                                            and i.superseded_at is null and i.executed_at is not null)::int
	                           from service_order_workshop w where w.service_order_id = $1::uuid`, orderID).Scan(&phase, &executed)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	out.Phase, out.PhaseLabel = phase, workshopPhaseLabel(phase)
	rows, err := tx.Query(ctx, linkSelect+` where l.service_order_id = $1::uuid order by l.created_at desc, l.id desc limit 20`, orderID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		v, opened, answered, _, err := scanLink(rows)
		if err != nil {
			return out, err
		}
		label := linkStatusLabel(v.Status, opened, answered, phase, executed)
		name := v.WorkshopName
		if name == "" {
			name = workshopName
		}
		out.Rows = append(out.Rows, WorkshopLinkRow{LinkID: v.ID, WorkshopName: name, Status: v.Status, StatusLabel: label,
			TokenLast4: v.TokenLast4, CreatedAt: v.CreatedAt, SentAt: v.SentAt, AnsweredAt: v.AnsweredAt})
		if out.Current == nil {
			vv := v
			out.Current = &vv
			out.Subline = label
		}
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	switch {
	case out.Current == nil:
		out.Headline, out.Subline = "Nenhum link enviado para a oficina", "Gere o link para a oficina começar o orçamento."
	case out.Current.SentAt != "":
		out.Headline = "Link enviado para a oficina"
	default:
		out.Headline = "Link gerado, ainda não enviado por e-mail"
	}
	return out, nil
}

// GetWorkshopLinkSituation — GET /ops/service-orders/{id}/workshop-link.
func (s *Service) GetWorkshopLinkSituation(ctx context.Context, scope kxdb.Scope, orderID string) (WorkshopLinkSituation, error) {
	id, err := parseID(orderID)
	if err != nil {
		return WorkshopLinkSituation{}, err
	}
	var out WorkshopLinkSituation
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = loadLinkSituation(ctx, tx, id)
		return err
	})
	return out, err
}

// IssueWorkshopLink gera o link da oficina (resend=false) ou reenvia (resend=true: gera outro e cancela o
// anterior). Envia por e-mail aos contatos quando há e-mail e mecanismo de envio.
func (s *Service) IssueWorkshopLink(ctx context.Context, scope kxdb.Scope, orderID string, in IssueWorkshopLinkInput, resend bool) (IssuedWorkshopLink, error) {
	id, err := parseID(orderID)
	if err != nil {
		return IssuedWorkshopLink{}, err
	}
	on, err := s.workshopEnabled(ctx, scope.TenantID)
	if err != nil {
		return IssuedWorkshopLink{}, wsUnavailable("Não foi possível conferir a política da empresa. Tente de novo em instantes.")
	}
	if !on {
		return IssuedWorkshopLink{}, errModuleOff
	}
	days := wsLinkDefaultDays
	if in.ExpiresInDays != nil {
		days = *in.ExpiresInDays
	}
	if days < 1 || days > wsLinkMaxDays {
		return IssuedWorkshopLink{}, friendly(fmt.Sprintf("A validade do link deve ficar entre 1 e %d dias.", wsLinkMaxDays))
	}
	var emails []string
	if in.Emails != nil {
		if emails, err = normalizeEmails(*in.Emails); err != nil {
			return IssuedWorkshopLink{}, err
		}
	}
	token, hash, last4, err := newWorkshopToken()
	if err != nil {
		return IssuedWorkshopLink{}, err
	}
	sendEmail := in.SendEmail == nil || *in.SendEmail
	var out IssuedWorkshopLink
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		step, err := lockWorkshopOrder(ctx, tx, id)
		if err != nil {
			return err
		}
		if step == "completed" || step == "cancelled" {
			return friendly("Esta O.S. já foi encerrada e não aceita novo link.")
		}
		var code, plate, tenantName, orderCenter string
		if err := tx.QueryRow(ctx, `select o.code, coalesce(v.plate,''), t.name, coalesce(o.workshop_id::text,'')
		                              from service_orders o join tenants t on t.id = o.tenant_id
		                              left join vehicles v on v.id = o.vehicle_id where o.id = $1::uuid`, id).Scan(&code, &plate, &tenantName, &orderCenter); err != nil {
			return err
		}
		centerID := orderCenter
		if in.ServiceCenterID != "" {
			if centerID, err = parseID(in.ServiceCenterID); err != nil {
				return friendly("Oficina não encontrada.")
			}
		}
		if centerID == "" {
			return friendly("Escolha a oficina antes de enviar o link.")
		}
		var centerName string
		var centerEmails []string
		if err := tx.QueryRow(ctx, `select name, contact_emails from service_centers where id = $1::uuid`, centerID).Scan(&centerName, &centerEmails); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Oficina não encontrada.")
			}
			return err
		}
		var activeCount, totalCount int
		var prevEmails []string
		if err := tx.QueryRow(ctx, `select count(*) filter (where cancelled_at is null and expires_at > now())::int, count(*)::int
		                              from service_order_links where service_order_id = $1::uuid`, id).Scan(&activeCount, &totalCount); err != nil {
			return err
		}
		if resend {
			if totalCount == 0 {
				return friendly("Esta O.S. ainda não tem link. Gere o link primeiro.")
			}
			if err := tx.QueryRow(ctx, `select recipient_emails from service_order_links where service_order_id = $1::uuid
			                              order by created_at desc, id desc limit 1`, id).Scan(&prevEmails); err != nil {
				return err
			}
		} else if activeCount > 0 {
			return friendly("Já existe um link ativo para esta O.S. Use Reenviar link para gerar outro e cancelar o anterior.")
		}
		if in.Emails == nil {
			emails = centerEmails
			if resend && len(prevEmails) > 0 {
				emails = prevEmails
			}
		}
		if emails == nil {
			emails = []string{}
		}
		if _, err := tx.Exec(ctx, `update service_order_links set cancelled_at = now(), cancelled_by = (select x.id from users x where x.id = $2::uuid)
		                              where service_order_id = $1::uuid and cancelled_at is null`, id, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		var linkID string
		if err := tx.QueryRow(ctx, `
			insert into service_order_links (tenant_id, service_order_id, service_center_id, token_hash, token_last4, recipient_emails, expires_at, created_by)
			values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, now() + make_interval(days => $7), (select x.id from users x where x.id = $8::uuid))
			returning id::text`, scope.TenantID.String(), id, centerID, hash, last4, emails, days, scope.UserID.String()).Scan(&linkID); err != nil {
			return mapWriteError(err)
		}
		if centerID != orderCenter {
			if _, err := tx.Exec(ctx, `update service_orders set workshop_id = $2::uuid, updated_at = now() where id = $1::uuid`, id, centerID); err != nil {
				return mapWriteError(err)
			}
		}
		if _, err := ensureWorkshopRow(ctx, tx, scope, id); err != nil {
			return err
		}
		out.Path = "/os-externa/" + token
		out.URL = s.workshop.WebOrigin + out.Path
		out.Email = WorkshopEmailResult{Requested: sendEmail, SentTo: []string{}}
		switch {
		case !sendEmail:
			out.Email.SkippedReason = "Envio por e-mail não pedido."
		case len(emails) == 0:
			out.Email.SkippedReason = "A oficina não tem e-mail de contato. Copie o link e envie por onde preferir."
		case s.workshop.Mailer == nil:
			out.Email.SkippedReason = "O envio de e-mail não está configurado. Copie o link e envie por onde preferir."
		default:
			subject := "Pedido de orçamento — O.S. " + code
			body := fmt.Sprintf("<p><strong>%s</strong> enviou um pedido de orçamento para a oficina <strong>%s</strong>.</p>"+
				"<p>O.S. %s%s.</p><p><a href=\"%s\">Abrir o pedido de orçamento</a></p>"+
				"<p>Se o botão não abrir, copie este endereço no navegador:<br>%s</p>"+
				"<p>Se você não esperava este e-mail, ignore-o.</p>",
				htmlEscape(tenantName), htmlEscape(centerName), htmlEscape(code), plateSuffix(plate), htmlEscape(out.URL), htmlEscape(out.URL))
			for _, to := range emails {
				if err := s.workshop.Mailer.EnqueueExternalEmail(ctx, tx, scope.TenantID, to, subject, body, true); err != nil {
					return fmt.Errorf("ops: enfileirar e-mail do link: %w", err)
				}
				out.Email.SentTo = append(out.Email.SentTo, to)
			}
			if _, err := tx.Exec(ctx, `update service_order_links set sent_at = now() where id = $1::uuid`, linkID); err != nil {
				return mapWriteError(err)
			}
		}
		detail := "Link gerado"
		if resend {
			detail = "Link reenviado (o anterior foi cancelado)"
		}
		if n := len(out.Email.SentTo); n > 0 {
			detail += fmt.Sprintf(" e enviado a %d e-mail(s)", n)
		}
		if err := insertHistory(ctx, tx, scope, id, "", "workshop_link", "", "", detail); err != nil {
			return err
		}
		v, _, _, _, err := scanLink(tx.QueryRow(ctx, linkSelect+` where l.id = $1::uuid`, linkID))
		out.Link = v
		out.Token = token
		return err
	})
	if err != nil {
		return IssuedWorkshopLink{}, err
	}
	return out, nil
}

func plateSuffix(plate string) string {
	if plate == "" {
		return ""
	}
	return " (placa " + htmlEscape(plate) + ")"
}

// CancelWorkshopLink — POST /ops/service-orders/{id}/workshop-link/cancel. Cancelar de novo é idempotente.
func (s *Service) CancelWorkshopLink(ctx context.Context, scope kxdb.Scope, orderID string) (WorkshopLinkSituation, error) {
	id, err := parseID(orderID)
	if err != nil {
		return WorkshopLinkSituation{}, err
	}
	var out WorkshopLinkSituation
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := lockWorkshopOrder(ctx, tx, id); err != nil {
			return err
		}
		var total int
		if err := tx.QueryRow(ctx, `select count(*)::int from service_order_links where service_order_id = $1::uuid`, id).Scan(&total); err != nil {
			return err
		}
		if total == 0 {
			return ErrNotFound
		}
		tag, err := tx.Exec(ctx, `update service_order_links set cancelled_at = now(), cancelled_by = (select x.id from users x where x.id = $2::uuid)
		                            where service_order_id = $1::uuid and cancelled_at is null`, id, scope.UserID.String())
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() > 0 {
			if err := insertHistory(ctx, tx, scope, id, "", "workshop_link", "", "", "Link cancelado"); err != nil {
				return err
			}
		}
		out, err = loadLinkSituation(ctx, tx, id)
		return err
	})
	return out, err
}
