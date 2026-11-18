package ops

// setup_supply.go — configurações de suprimentos que têm leitor pronto:
//   - níveis de aprovação com contatos e alçada (aquisição e manutenção externa):
//     ApprovalLevels, RequiredApprovalLevel, ApprovalLevelForAmount;
//   - compradores da aquisição: ListBuyers;
//   - informações do ativo no pedido de peça do almoxarifado: StockAssetFields, ResolveStockAssetInfo.

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

const maxApprovalLevels = 6

// ---------- níveis de aprovação ----------

type ApprovalContact struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	WhatsApp string `json:"whatsapp"`
	Notify   bool   `json:"notify"`
}

type ApprovalLevel struct {
	Level       int               `json:"level"`
	DirectLimit *float64          `json:"direct_limit"` // aprova direto até este valor; acima sobe para o próximo nível
	Contacts    []ApprovalContact `json:"contacts"`
}

func validApprovalFlow(flow string) bool {
	return flow == "acquisition" || flow == "external_maintenance"
}

// ApprovalLevels lê os níveis do fluxo ("acquisition" ou "external_maintenance"), em ordem.
// Quem aprova orçamento deve notificar os contatos com Notify ligado do nível indicado por
// RequiredApprovalLevel.
func (s *Service) ApprovalLevels(ctx context.Context, scope kxdb.Scope, flow string) ([]ApprovalLevel, error) {
	if !validApprovalFlow(flow) {
		return nil, friendly("Fluxo inválido.")
	}
	out := []ApprovalLevel{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select id::text, level, direct_limit::float8 from setup_approval_levels where flow = $1 order by level`, flow)
		if err != nil {
			return err
		}
		ids := []string{}
		for rows.Next() {
			var id string
			var l ApprovalLevel
			if err := rows.Scan(&id, &l.Level, &l.DirectLimit); err != nil {
				rows.Close()
				return err
			}
			l.Contacts = []ApprovalContact{}
			out = append(out, l)
			ids = append(ids, id)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for i, id := range ids {
			cr, err := tx.Query(ctx, `select name, email, whatsapp, notify from setup_approval_contacts where level_id = $1::uuid order by position, id`, id)
			if err != nil {
				return err
			}
			for cr.Next() {
				var c ApprovalContact
				if err := cr.Scan(&c.Name, &c.Email, &c.WhatsApp, &c.Notify); err != nil {
					cr.Close()
					return err
				}
				out[i].Contacts = append(out[i].Contacts, c)
			}
			cr.Close()
			if err := cr.Err(); err != nil {
				return err
			}
		}
		return nil
	})
	return out, err
}

func looksLikeEmail(e string) bool {
	at := strings.Index(e, "@")
	return at > 0 && at < len(e)-3 && strings.Contains(e[at:], ".") && !strings.ContainsAny(e, " ,;")
}

// PutApprovalLevels substitui os níveis do fluxo. Os níveis são numerados pela ordem recebida (1 a 6).
// A aprovação direta do último nível é descartada: não há nível acima para onde subir.
func (s *Service) PutApprovalLevels(ctx context.Context, scope kxdb.Scope, flow string, in []ApprovalLevel) ([]ApprovalLevel, error) {
	if !validApprovalFlow(flow) {
		return nil, friendly("Fluxo inválido.")
	}
	if len(in) > maxApprovalLevels {
		return nil, friendly("É possível ter no máximo 6 níveis de aprovação.")
	}
	for i := range in {
		in[i].Level = i + 1
		if in[i].DirectLimit != nil && (*in[i].DirectLimit <= 0 || *in[i].DirectLimit > 1e12) {
			return nil, friendly(fmt.Sprintf("Nível %d: o valor da aprovação direta deve ser maior que zero.", i+1))
		}
		if i == len(in)-1 {
			in[i].DirectLimit = nil
		}
		if len(in[i].Contacts) == 0 {
			return nil, friendly(fmt.Sprintf("Nível %d: adicione ao menos um contato.", i+1))
		}
		for j := range in[i].Contacts {
			c := &in[i].Contacts[j]
			c.Name, c.Email, c.WhatsApp = strings.TrimSpace(c.Name), strings.TrimSpace(c.Email), strings.TrimSpace(c.WhatsApp)
			if c.Name == "" {
				return nil, friendly(fmt.Sprintf("Nível %d: informe o nome de cada contato.", i+1))
			}
			if c.Email != "" && !looksLikeEmail(c.Email) {
				return nil, friendly(fmt.Sprintf("Nível %d: e-mail inválido em %s.", i+1, c.Name))
			}
			if c.Notify && c.Email == "" && c.WhatsApp == "" {
				return nil, friendly(fmt.Sprintf("Nível %d: para notificar %s, informe o e-mail ou o WhatsApp.", i+1, c.Name))
			}
		}
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `delete from setup_approval_levels where flow = $1`, flow); err != nil {
			return err
		}
		for _, l := range in {
			var id string
			if err := tx.QueryRow(ctx, `
				insert into setup_approval_levels (tenant_id, flow, level, direct_limit) values ($1::uuid, $2, $3, $4) returning id::text`,
				scope.TenantID.String(), flow, l.Level, l.DirectLimit).Scan(&id); err != nil {
				return mapWriteError(err)
			}
			for j, c := range l.Contacts {
				if _, err := tx.Exec(ctx, `
					insert into setup_approval_contacts (tenant_id, level_id, name, email, whatsapp, notify, position)
					values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)`,
					scope.TenantID.String(), id, c.Name, c.Email, c.WhatsApp, c.Notify, j); err != nil {
					return mapWriteError(err)
				}
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.ApprovalLevels(ctx, scope, flow)
}

// ApprovalLevelForAmount diz qual nível deve aprovar um valor: o primeiro nível, na ordem, cuja
// aprovação direta cobre o valor (valor <= limite). Nível intermediário sem limite não aprova
// direto: o valor sempre sobe. O último nível aprova o que chegar. Sem níveis devolve nil.
func ApprovalLevelForAmount(levels []ApprovalLevel, amount float64) *ApprovalLevel {
	if len(levels) == 0 {
		return nil
	}
	sorted := append([]ApprovalLevel(nil), levels...)
	sort.Slice(sorted, func(i, j int) bool { return sorted[i].Level < sorted[j].Level })
	cents := func(v float64) int64 { return int64(math.Round(v * 100)) }
	for i := range sorted {
		last := i == len(sorted)-1
		if last || (sorted[i].DirectLimit != nil && cents(amount) <= cents(*sorted[i].DirectLimit)) {
			return &sorted[i]
		}
	}
	return nil
}

// RequiredApprovalLevel lê os níveis do fluxo e aplica ApprovalLevelForAmount.
func (s *Service) RequiredApprovalLevel(ctx context.Context, scope kxdb.Scope, flow string, amount float64) (*ApprovalLevel, error) {
	levels, err := s.ApprovalLevels(ctx, scope, flow)
	if err != nil {
		return nil, err
	}
	return ApprovalLevelForAmount(levels, amount), nil
}

// ---------- compradores ----------

type Buyer struct {
	Name   string `json:"name"`
	Email  string `json:"email"`
	Code   string `json:"code"`
	Notify bool   `json:"notify"`
}

// ListBuyers devolve os compradores que podem assumir cotações (com o código de integração).
func (s *Service) ListBuyers(ctx context.Context, scope kxdb.Scope) ([]Buyer, error) {
	out := []Buyer{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select name, email, code, notify from setup_buyers order by position, id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var b Buyer
			if err := rows.Scan(&b.Name, &b.Email, &b.Code, &b.Notify); err != nil {
				return err
			}
			out = append(out, b)
		}
		return rows.Err()
	})
	return out, err
}

func (s *Service) PutBuyers(ctx context.Context, scope kxdb.Scope, in []Buyer) ([]Buyer, error) {
	if len(in) > 200 {
		return nil, friendly("Compradores demais para uma lista só.")
	}
	emails, codes := map[string]bool{}, map[string]bool{}
	for i := range in {
		b := &in[i]
		b.Name, b.Email, b.Code = strings.TrimSpace(b.Name), strings.TrimSpace(b.Email), strings.TrimSpace(b.Code)
		if b.Name == "" || b.Email == "" {
			return nil, friendly("Preencha o nome e o e-mail de cada comprador.")
		}
		if !looksLikeEmail(b.Email) {
			return nil, friendly("E-mail inválido em " + b.Name + ".")
		}
		if len([]rune(b.Code)) > 60 {
			return nil, friendly("O código de integração pode ter no máximo 60 caracteres.")
		}
		ek, ck := strings.ToLower(b.Email), strings.ToLower(b.Code)
		if emails[ek] || (ck != "" && codes[ck]) {
			return nil, friendly("E-mail ou código já utilizado em outra linha.")
		}
		emails[ek] = true
		if ck != "" {
			codes[ck] = true
		}
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `delete from setup_buyers`); err != nil {
			return err
		}
		for i, b := range in {
			if _, err := tx.Exec(ctx, `insert into setup_buyers (tenant_id, name, email, code, notify, position) values ($1::uuid,$2,$3,$4,$5,$6)`,
				scope.TenantID.String(), b.Name, b.Email, b.Code, b.Notify, i); err != nil {
				return mapWriteError(err)
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.ListBuyers(ctx, scope)
}

// ---------- informações do ativo no almoxarifado ----------

type AssetFieldOption struct {
	Key   string `json:"key"`
	Label string `json:"label"`
}

// AssetFieldOptions são as informações do ativo que podem ser escolhidas (colunas do cadastro de veículos).
var AssetFieldOptions = []AssetFieldOption{
	{"plate", "Placa"}, {"fleet_number", "Frota"}, {"brand", "Marca"}, {"model", "Modelo"},
	{"year", "Ano"}, {"kind", "Tipo"}, {"odometer_km", "Hodômetro (km)"},
}

const maxStockAssetFields = 2

func assetOption(key string) (AssetFieldOption, bool) {
	for _, o := range AssetFieldOptions {
		if o.Key == key {
			return o, true
		}
	}
	return AssetFieldOption{}, false
}

// StockAssetFields devolve as informações escolhidas (até 2), na ordem.
func (s *Service) StockAssetFields(ctx context.Context, scope kxdb.Scope) ([]AssetFieldOption, error) {
	out := []AssetFieldOption{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, `select field from setup_stock_asset_fields order by position`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var k string
			if err := rows.Scan(&k); err != nil {
				return err
			}
			if o, ok := assetOption(k); ok {
				out = append(out, o)
			}
		}
		return rows.Err()
	})
	return out, err
}

func (s *Service) PutStockAssetFields(ctx context.Context, scope kxdb.Scope, keys []string) ([]AssetFieldOption, error) {
	if len(keys) > maxStockAssetFields {
		return nil, friendly("Só é permitido escolher até 2 opções.")
	}
	seen := map[string]bool{}
	for _, k := range keys {
		if _, ok := assetOption(k); !ok || seen[k] {
			return nil, friendly("Informação do ativo inválida.")
		}
		seen[k] = true
	}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `delete from setup_stock_asset_fields`); err != nil {
			return err
		}
		for i, k := range keys {
			if _, err := tx.Exec(ctx, `insert into setup_stock_asset_fields (tenant_id, field, position) values ($1::uuid,$2,$3)`, scope.TenantID.String(), k, i); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return s.StockAssetFields(ctx, scope)
}

// StockAssetValue é uma informação do ativo já com o valor.
type StockAssetValue struct {
	Key   string `json:"key"`
	Label string `json:"label"`
	Value string `json:"value"`
}

var vehicleKindLabel = map[string]string{
	"tractor": "Cavalo", "trailer": "Carreta", "truck": "Caminhão", "van": "Van", "utility": "Utilitário", "other": "Outro",
}

// ResolveStockAssetInfo devolve, para o veículo, o valor de cada informação escolhida na configuração
// (vazio quando o cadastro não tem o dado). O painel do almoxarifado mostra o resultado junto do
// número da O.S. Sem configuração, devolve lista vazia. Veículo de outra empresa: ErrNotFound.
func (s *Service) ResolveStockAssetInfo(ctx context.Context, scope kxdb.Scope, vehicleID string) ([]StockAssetValue, error) {
	var out []StockAssetValue
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = resolveStockAssetInfoTx(ctx, tx, vehicleID)
		return err
	})
	return out, err
}

// resolveStockAssetInfoTx é ResolveStockAssetInfo dentro de uma transação já aberta (a mesma que
// monta a solicitação de peças).
func resolveStockAssetInfoTx(ctx context.Context, tx pgx.Tx, vehicleID string) ([]StockAssetValue, error) {
	vid, err := parseID(vehicleID)
	if err != nil {
		return nil, err
	}
	out := []StockAssetValue{}
	err = func() error {
		var plate, fleet, brand, model, kind string
		var year, odo *int
		if err := tx.QueryRow(ctx, `
			select plate, coalesce(fleet_number,''), coalesce(brand,''), coalesce(model,''), kind, year, odometer_km
			  from vehicles where id = $1::uuid`, vid).Scan(&plate, &fleet, &brand, &model, &kind, &year, &odo); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		rows, err := tx.Query(ctx, `select field from setup_stock_asset_fields order by position`)
		if err != nil {
			return err
		}
		var keys []string
		for rows.Next() {
			var k string
			if err := rows.Scan(&k); err != nil {
				rows.Close()
				return err
			}
			keys = append(keys, k)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		for _, k := range keys {
			opt, ok := assetOption(k)
			if !ok {
				continue
			}
			v := ""
			switch k {
			case "plate":
				v = plate
			case "fleet_number":
				v = fleet
			case "brand":
				v = brand
			case "model":
				v = model
			case "kind":
				v = vehicleKindLabel[kind]
			case "year":
				if year != nil {
					v = fmt.Sprint(*year)
				}
			case "odometer_km":
				if odo != nil {
					v = fmt.Sprint(*odo)
				}
			}
			out = append(out, StockAssetValue{Key: k, Label: opt.Label, Value: v})
		}
		return nil
	}()
	return out, err
}
