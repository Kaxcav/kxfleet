package ops

// category_link.go — ligações da regra de categoria (configuração de Ordem de Serviço) com
// todos os pontos em que uma O.S. ou um apontamento nasce.
//
//   - Caminhos de pessoa (site, apontamento novo, edição de categoria): a categoria é validada
//     de verdade (ValidateCategoryTx) e a recusa volta para quem digitou.
//   - Caminhos automáticos (checklist, não conformidade, robô, preventiva, oficina): nunca
//     falham por causa de categoria nem da regra. A categoria é ajustada para o nome cadastrado
//     quando bate, e fica como veio quando não bate; a regra roda dentro de um ponto de
//     salvamento, então qualquer erro dela só desfaz a própria regra.
//
// Empresa sem nenhuma categoria cadastrada: nada muda em relação ao comportamento anterior.

import (
	"context"
	"errors"
	"log/slog"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// MatchCategoryTx procura a categoria cadastrada e ativa (sem diferenciar maiúsculas).
// configured = a empresa tem ao menos uma categoria; ok = achou; name = nome exato cadastrado.
func MatchCategoryTx(ctx context.Context, tx pgx.Tx, category string) (name string, configured, ok bool, err error) {
	var total int
	if err = tx.QueryRow(ctx, `select count(*) from os_setup_categories`).Scan(&total); err != nil {
		return "", false, false, err
	}
	if total == 0 {
		return strings.TrimSpace(category), false, true, nil
	}
	err = tx.QueryRow(ctx, `select name from os_setup_categories where active and lower(btrim(name)) = lower(btrim($1))`, category).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return strings.TrimSpace(category), true, false, nil
	}
	return name, true, err == nil, err
}

// SoftCategoryTx é para quem nasce sozinho (checklist, não conformidade, robô, preventiva): devolve
// o nome exato cadastrado quando a categoria bate e o texto como veio quando não bate. Nunca recusa.
func SoftCategoryTx(ctx context.Context, tx pgx.Tx, category string) string {
	name, _, _, err := MatchCategoryTx(ctx, tx, category)
	if err != nil {
		return strings.TrimSpace(category)
	}
	return name
}

// ApplyCategoryRuleSafeTx roda ApplyCategoryRuleTx dentro de um ponto de salvamento: se a regra
// falhar por qualquer motivo, só ela é desfeita, a transação de quem criou a O.S. segue e o
// problema vai para o registro do servidor. Usada nos caminhos automáticos (ingestão de
// checklist é caminho crítico e idempotente: a regra não pode derrubar nem duplicar nada).
func ApplyCategoryRuleSafeTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string) RuleApplication {
	sp, err := tx.Begin(ctx)
	if err != nil {
		slog.Warn("regra da categoria: não abriu ponto de salvamento", "order", orderID, "err", err)
		return RuleApplication{CandidateIDs: []string{}}
	}
	out, err := ApplyCategoryRuleTx(ctx, sp, scope, orderID)
	if err != nil {
		_ = sp.Rollback(ctx)
		slog.Warn("regra da categoria não aplicada", "order", orderID, "err", err)
		return RuleApplication{CandidateIDs: []string{}}
	}
	if err := sp.Commit(ctx); err != nil {
		slog.Warn("regra da categoria: falha ao confirmar", "order", orderID, "err", err)
		return RuleApplication{CandidateIDs: []string{}}
	}
	return out
}

// workshopCategoryTx escolhe a categoria de um apontamento complementar vindo da oficina (link
// público, texto livre). Nunca recusa: vazio ou fora da lista cadastrada cai na categoria da
// O.S.; se bate com uma cadastrada, usa o nome exato.
func workshopCategoryTx(ctx context.Context, tx pgx.Tx, typed, orderCategory string) (string, error) {
	typed = strings.TrimSpace(typed)
	if typed == "" {
		return orderCategory, nil
	}
	name, configured, ok, err := MatchCategoryTx(ctx, tx, typed)
	if err != nil {
		return "", err
	}
	if configured && !ok {
		return orderCategory, nil
	}
	return name, nil
}

// ApplyRuleToNewOrderTx é para O.S. que nasceu por SQL fora do pacote (ex.: a aberta pela não
// conformidade, cuja categoria vem do rótulo da NC): ajusta a categoria da O.S. para o nome
// cadastrado, se bater, e aplica a regra (sem nunca falhar).
func ApplyRuleToNewOrderTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string) RuleApplication {
	var cat string
	if err := tx.QueryRow(ctx, `select category from service_orders where id = $1::uuid`, orderID).Scan(&cat); err == nil {
		if name := SoftCategoryTx(ctx, tx, cat); name != cat {
			if _, err := tx.Exec(ctx, `update service_orders set category = $2 where id = $1::uuid`, orderID, name); err != nil {
				// a transação do chamador não pode ficar abortada por causa desse ajuste
				return RuleApplication{CandidateIDs: []string{}}
			}
		}
	}
	return ApplyCategoryRuleSafeTx(ctx, tx, scope, orderID)
}
