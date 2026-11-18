package ops

// setup_os.go — Configuração de Ordem de Serviço (/ops/setup/service-orders): categorias com cor,
// regra de responsável e executor por categoria, nomes e cores de prioridade e complexidade,
// formulário de tratativa. Funções para outras frentes chamarem:
//   - ValidateCategoryTx            (valida a categoria ao criar apontamento)
//   - ApplyCategoryRule[Tx]         (aplica a regra da categoria a uma O.S. recém-criada)
//   - AcceptAuction                 (primeiro a aceitar vira executor)
//   - DetailOwnerOfOrder            (quem detalha a O.S., conforme a regra da categoria)
//   - CategoryPartListType          (Cavalo ou Carreta, por categoria)
//   - TreatmentForm                 (formulário de tratativa escolhido)
//   - ListSetupCategories / ListSetupLevels (listas para as telas de O.S.)
// Tudo roda em WithRequestTx(scope): o isolamento por empresa vem da RLS.

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

var hexColorRE = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)

// validateHexColor: cor vem do usuário; só aceita #RRGGBB.
func validateHexColor(c string) (string, error) {
	c = strings.TrimSpace(c)
	if !hexColorRE.MatchString(c) {
		return "", friendly("Cor inválida. Use o código hexadecimal, por exemplo #dc3545.")
	}
	return strings.ToLower(c), nil
}

// SetupUser é um usuário citado numa regra (nome para a tela).
type SetupUser struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// CategoryRule é a regra própria de uma categoria (ausente = a categoria não tem regra automática).
type CategoryRule struct {
	PartListType    string      `json:"part_list_type"`    // "" | "cavalo" | "carreta"
	ExecutorMode    string      `json:"executor_mode"`     // "trigger" | "specific" | "group"
	Executors       []SetupUser `json:"executors"`         // specific: 1; group: vários
	FirstAccept     bool        `json:"first_accept"`      // leilão (só com grupo)
	DetailOwnerType string      `json:"detail_owner_type"` // "responsible" | "executor"
	Responsible     *SetupUser  `json:"responsible"`
}

type SetupCategory struct {
	ID       string        `json:"id"`
	Name     string        `json:"name"`
	Color    string        `json:"color"`
	Active   bool          `json:"active"`
	Position int           `json:"position"`
	InUse    int           `json:"in_use"` // O.S. e serviços que usam a categoria
	Rule     *CategoryRule `json:"rule"`
}

type SetupLevel struct {
	Key      string `json:"key"`
	Name     string `json:"name"`
	Color    string `json:"color"`
	Priority int    `json:"priority,omitempty"` // só criticidade: 1 (baixa) a 4 (urgente)
}

type OSSetup struct {
	Configured        bool            `json:"configured"` // já existe configuração salva
	TreatmentFormID   string          `json:"treatment_form_id"`
	TreatmentFormName string          `json:"treatment_form_name"`
	Categories        []SetupCategory `json:"categories"`
	Criticalities     []SetupLevel    `json:"criticalities"`
	Complexities      []SetupLevel    `json:"complexities"`
}

var defaultCriticalities = []SetupLevel{
	{Key: "low", Name: "Baixa", Color: "#a7f3d0", Priority: 1},
	{Key: "medium", Name: "Média", Color: "#fde68a", Priority: 2},
	{Key: "high", Name: "Alta", Color: "#fed7aa", Priority: 3},
	{Key: "urgent", Name: "Urgente", Color: "#fecaca", Priority: 4},
}

var defaultComplexities = []SetupLevel{
	{Key: "low", Name: "Baixo Esforço", Color: "#c3d0dc"},
	{Key: "medium", Name: "Médio Esforço", Color: "#8097db"},
	{Key: "high", Name: "Alto Esforço", Color: "#365adc"},
}

var commonCategories = []struct{ name, color string }{
	{"Motor", "#dc3545"}, {"Elétrica", "#007bff"}, {"Borracharia", "#343a40"}, {"Suspensão", "#fd7e14"},
	{"Direção", "#20c997"}, {"Arrefecimento", "#17a2b8"}, {"Baú", "#6c757d"}, {"Cabine", "#6f42c1"},
}

// ---------- leitura ----------

func loadLevels(ctx context.Context, tx pgx.Tx, kind string, defaults []SetupLevel) ([]SetupLevel, error) {
	rows, err := tx.Query(ctx, `select key, name, color from os_setup_levels where kind = $1`, kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	saved := map[string]SetupLevel{}
	for rows.Next() {
		var l SetupLevel
		if err := rows.Scan(&l.Key, &l.Name, &l.Color); err != nil {
			return nil, err
		}
		saved[l.Key] = l
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := make([]SetupLevel, 0, len(defaults))
	for _, d := range defaults {
		if s, ok := saved[d.Key]; ok {
			d.Name, d.Color = s.Name, s.Color
		}
		out = append(out, d)
	}
	return out, nil
}

const categorySelect = `
  select c.id::text, c.name, c.color, c.active, c.position, c.rule_enabled, coalesce(c.part_list_type, ''),
         c.executor_mode, c.executor_user_ids::text[], c.first_accept, c.detail_owner_type, coalesce(c.responsible_id::text, ''),
         (select count(*) from service_orders o where lower(btrim(o.category)) = lower(btrim(c.name)))
         + (select count(*) from service_catalog s where s.category_id = c.id)
  from os_setup_categories c`

func userNames(ctx context.Context, tx pgx.Tx, ids []string) (map[string]string, error) {
	out := map[string]string{}
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `select id::text, name from users where id = any($1::uuid[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, name string
		if err := rows.Scan(&id, &name); err != nil {
			return nil, err
		}
		out[id] = name
	}
	return out, rows.Err()
}

func loadCategories(ctx context.Context, tx pgx.Tx, where string, args ...any) ([]SetupCategory, error) {
	rows, err := tx.Query(ctx, categorySelect+where+` order by c.position, c.created_at, c.id`, args...)
	if err != nil {
		return nil, err
	}
	type rawRule struct {
		enabled     bool
		part, mode  string
		execs       []string
		first       bool
		detail, who string
	}
	var cats []SetupCategory
	var raws []rawRule
	ids := map[string]bool{}
	for rows.Next() {
		var c SetupCategory
		var r rawRule
		if err := rows.Scan(&c.ID, &c.Name, &c.Color, &c.Active, &c.Position, &r.enabled, &r.part, &r.mode, &r.execs, &r.first, &r.detail, &r.who, &c.InUse); err != nil {
			rows.Close()
			return nil, err
		}
		cats = append(cats, c)
		raws = append(raws, r)
		for _, id := range r.execs {
			ids[id] = true
		}
		if r.who != "" {
			ids[r.who] = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	list := make([]string, 0, len(ids))
	for id := range ids {
		list = append(list, id)
	}
	names, err := userNames(ctx, tx, list)
	if err != nil {
		return nil, err
	}
	for i, r := range raws {
		if !r.enabled {
			continue
		}
		rule := &CategoryRule{PartListType: r.part, ExecutorMode: r.mode, FirstAccept: r.first, DetailOwnerType: r.detail, Executors: []SetupUser{}}
		for _, id := range r.execs {
			rule.Executors = append(rule.Executors, SetupUser{ID: id, Name: names[id]})
		}
		if r.who != "" {
			rule.Responsible = &SetupUser{ID: r.who, Name: names[r.who]}
		}
		cats[i].Rule = rule
	}
	if cats == nil {
		cats = []SetupCategory{}
	}
	return cats, nil
}

// ListSetupCategories devolve as categorias da empresa (só as ativas quando activeOnly).
// As telas de O.S. usam esta lista no lugar do texto livre.
func (s *Service) ListSetupCategories(ctx context.Context, scope kxdb.Scope, activeOnly bool) ([]SetupCategory, error) {
	var out []SetupCategory
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		where := ""
		if activeOnly {
			where = ` where c.active`
		}
		out, err = loadCategories(ctx, tx, where)
		return err
	})
	return out, err
}

// ListSetupLevels devolve nome e cor de cada prioridade (low…urgent) e complexidade (low…high).
func (s *Service) ListSetupLevels(ctx context.Context, scope kxdb.Scope) (crit, compl []SetupLevel, err error) {
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var e error
		if crit, e = loadLevels(ctx, tx, "criticality", defaultCriticalities); e != nil {
			return e
		}
		compl, e = loadLevels(ctx, tx, "complexity", defaultComplexities)
		return e
	})
	return crit, compl, err
}

func (s *Service) GetOSSetup(ctx context.Context, scope kxdb.Scope) (OSSetup, error) {
	var out OSSetup
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var formID, formName *string
		err := tx.QueryRow(ctx, `
			select s.treatment_form_id::text, t.name from os_setup s
			left join checklist_templates t on t.id = s.treatment_form_id`).Scan(&formID, &formName)
		switch {
		case err == nil:
			out.Configured = true
			if formID != nil {
				out.TreatmentFormID = *formID
			}
			if formName != nil {
				out.TreatmentFormName = *formName
			}
		case errors.Is(err, pgx.ErrNoRows):
		default:
			return err
		}
		if out.Categories, err = loadCategories(ctx, tx, ""); err != nil {
			return err
		}
		if out.Criticalities, err = loadLevels(ctx, tx, "criticality", defaultCriticalities); err != nil {
			return err
		}
		out.Complexities, err = loadLevels(ctx, tx, "complexity", defaultComplexities)
		return err
	})
	return out, err
}

// ---------- gravação ----------

type LevelInput struct {
	Key   string `json:"key"`
	Name  string `json:"name"`
	Color string `json:"color"`
}

type OSSetupInput struct {
	TreatmentFormID string       `json:"treatment_form_id"`
	Criticalities   []LevelInput `json:"criticalities"`
	Complexities    []LevelInput `json:"complexities"`
}

func normalizeLevels(in []LevelInput, defaults []SetupLevel, label string) ([]LevelInput, error) {
	if len(in) == 0 {
		return nil, nil // não mexe
	}
	valid := map[string]bool{}
	for _, d := range defaults {
		valid[d.Key] = true
	}
	seen := map[string]bool{}
	out := make([]LevelInput, 0, len(in))
	for _, l := range in {
		if !valid[l.Key] {
			return nil, friendly(label + ": nível inválido.")
		}
		if seen[l.Key] {
			return nil, friendly(label + ": nível repetido.")
		}
		seen[l.Key] = true
		l.Name = strings.TrimSpace(l.Name)
		if l.Name == "" || len([]rune(l.Name)) > 60 {
			return nil, friendly("Preencha todos os campos obrigatórios.")
		}
		c, err := validateHexColor(l.Color)
		if err != nil {
			return nil, err
		}
		l.Color = c
		out = append(out, l)
	}
	return out, nil
}

// PutOSSetup grava o formulário de tratativa e os nomes/cores de prioridade e complexidade.
// Devolve created=true quando é a primeira configuração da empresa.
func (s *Service) PutOSSetup(ctx context.Context, scope kxdb.Scope, in OSSetupInput) (OSSetup, bool, error) {
	formID := strings.TrimSpace(in.TreatmentFormID)
	if formID == "" {
		return OSSetup{}, false, friendly("Selecione um formulário de tratativa para salvar a configuração.")
	}
	fid, err := parseID(formID)
	if err != nil {
		return OSSetup{}, false, friendly("Selecione um formulário de tratativa para salvar a configuração.")
	}
	crit, err := normalizeLevels(in.Criticalities, defaultCriticalities, "Prioridade")
	if err != nil {
		return OSSetup{}, false, err
	}
	compl, err := normalizeLevels(in.Complexities, defaultComplexities, "Complexidade")
	if err != nil {
		return OSSetup{}, false, err
	}
	created := false
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var ok bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from checklist_templates where id = $1::uuid and status = 'active' and current_version > 0)`, fid).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return friendly("O formulário escolhido não existe ou não está publicado.")
		}
		var existed bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from os_setup)`).Scan(&existed); err != nil {
			return err
		}
		created = !existed
		if _, err := tx.Exec(ctx, `
			insert into os_setup (tenant_id, treatment_form_id, updated_by) values ($1::uuid, $2::uuid, $3::uuid)
			on conflict (tenant_id) do update set treatment_form_id = excluded.treatment_form_id,
			  updated_by = excluded.updated_by, updated_at = now()`,
			scope.TenantID.String(), fid, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		for kind, list := range map[string][]LevelInput{"criticality": crit, "complexity": compl} {
			for _, l := range list {
				if _, err := tx.Exec(ctx, `
					insert into os_setup_levels (tenant_id, kind, key, name, color) values ($1::uuid, $2, $3, $4, $5)
					on conflict (tenant_id, kind, key) do update set name = excluded.name, color = excluded.color`,
					scope.TenantID.String(), kind, l.Key, l.Name, l.Color); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return OSSetup{}, false, err
	}
	out, err := s.GetOSSetup(ctx, scope)
	return out, created, err
}

// categoryInUseMessage descreve quem usa a categoria ("" = ninguém).
func categoryUsage(ctx context.Context, tx pgx.Tx, id string) (name string, orders, services int, err error) {
	if err = tx.QueryRow(ctx, `select name from os_setup_categories where id = $1::uuid`, id).Scan(&name); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return "", 0, 0, ErrNotFound
		}
		return "", 0, 0, err
	}
	err = tx.QueryRow(ctx, `
		select (select count(*) from service_orders where lower(btrim(category)) = lower(btrim($2))),
		       (select count(*) from service_catalog where category_id = $1::uuid)`, id, name).Scan(&orders, &services)
	return name, orders, services, err
}

func (s *Service) CreateSetupCategory(ctx context.Context, scope kxdb.Scope, name, color string) (SetupCategory, error) {
	name = strings.TrimSpace(name)
	if name == "" || len([]rune(name)) > 80 {
		return SetupCategory{}, friendly("Preencha todos os campos obrigatórios.")
	}
	color, err := validateHexColor(color)
	if err != nil {
		return SetupCategory{}, err
	}
	var out SetupCategory
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		if err := tx.QueryRow(ctx, `
			insert into os_setup_categories (tenant_id, name, color, position)
			values ($1::uuid, $2, $3, coalesce((select max(position) + 1 from os_setup_categories), 0)) returning id::text`,
			scope.TenantID.String(), name, color).Scan(&id); err != nil {
			return mapCategoryError(err)
		}
		list, err := loadCategories(ctx, tx, ` where c.id = $1::uuid`, id)
		if err != nil || len(list) == 0 {
			return err
		}
		out = list[0]
		return nil
	})
	return out, err
}

func mapCategoryError(err error) error {
	if err != nil && strings.Contains(err.Error(), "os_setup_categories_name_uq") {
		return friendly("Já existe uma categoria com esse nome.")
	}
	return mapWriteError(err)
}

// CategoryPatch: campos presentes são alterados.
type CategoryPatch struct {
	Name   *string `json:"name"`
	Color  *string `json:"color"`
	Active *bool   `json:"active"`
}

func (s *Service) UpdateSetupCategory(ctx context.Context, scope kxdb.Scope, id string, p CategoryPatch) (SetupCategory, error) {
	cid, err := parseID(id)
	if err != nil {
		return SetupCategory{}, err
	}
	var out SetupCategory
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		name, orders, services, err := categoryUsage(ctx, tx, cid)
		if err != nil {
			return err
		}
		if p.Name != nil {
			n := strings.TrimSpace(*p.Name)
			if n == "" || len([]rune(n)) > 80 {
				return friendly("Preencha todos os campos obrigatórios.")
			}
			if n != name && (orders > 0 || services > 0) {
				return friendly("Esta categoria já está em uso, por isso o nome não pode mudar. Desative-a e crie outra com o novo nome.")
			}
			if _, err := tx.Exec(ctx, `update os_setup_categories set name = $2, updated_at = now() where id = $1::uuid`, cid, n); err != nil {
				return mapCategoryError(err)
			}
		}
		if p.Color != nil {
			c, err := validateHexColor(*p.Color)
			if err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `update os_setup_categories set color = $2, updated_at = now() where id = $1::uuid`, cid, c); err != nil {
				return err
			}
		}
		if p.Active != nil {
			if _, err := tx.Exec(ctx, `update os_setup_categories set active = $2, updated_at = now() where id = $1::uuid`, cid, *p.Active); err != nil {
				return err
			}
		}
		list, err := loadCategories(ctx, tx, ` where c.id = $1::uuid`, cid)
		if err != nil || len(list) == 0 {
			return err
		}
		out = list[0]
		return nil
	})
	return out, err
}

// DeleteSetupCategory apaga a categoria; em uso, recusa e orienta a desativar.
func (s *Service) DeleteSetupCategory(ctx context.Context, scope kxdb.Scope, id string) error {
	cid, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		_, orders, services, err := categoryUsage(ctx, tx, cid)
		if err != nil {
			return err
		}
		if orders > 0 || services > 0 {
			return friendly(fmt.Sprintf("Esta categoria está em uso (%d O.S. e %d serviços) e não pode ser excluída. Desative-a para que deixe de ser oferecida.", orders, services))
		}
		_, err = tx.Exec(ctx, `delete from os_setup_categories where id = $1::uuid`, cid)
		return err
	})
}

// SeedCommonCategories cria as categorias mais comuns que ainda não existem. Devolve quantas criou.
func (s *Service) SeedCommonCategories(ctx context.Context, scope kxdb.Scope) (int, error) {
	n := 0
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		for _, c := range commonCategories {
			tag, err := tx.Exec(ctx, `
				insert into os_setup_categories (tenant_id, name, color, position)
				values ($1::uuid, $2, $3, coalesce((select max(position) + 1 from os_setup_categories), 0))
				on conflict do nothing`, scope.TenantID.String(), c.name, c.color)
			if err != nil {
				return err
			}
			n += int(tag.RowsAffected())
		}
		return nil
	})
	return n, err
}

// ---------- regra por categoria ----------

type CategoryRuleInput struct {
	Enabled         bool     `json:"enabled"`
	PartListType    string   `json:"part_list_type"`
	ExecutorMode    string   `json:"executor_mode"`
	ExecutorUserIDs []string `json:"executor_user_ids"`
	FirstAccept     bool     `json:"first_accept"`
	DetailOwnerType string   `json:"detail_owner_type"`
	ResponsibleID   string   `json:"responsible_id"`
}

func (s *Service) PutCategoryRule(ctx context.Context, scope kxdb.Scope, id string, in CategoryRuleInput) (SetupCategory, error) {
	cid, err := parseID(id)
	if err != nil {
		return SetupCategory{}, err
	}
	if !in.Enabled {
		in = CategoryRuleInput{}
	} else {
		if in.PartListType != "" && in.PartListType != "cavalo" && in.PartListType != "carreta" {
			return SetupCategory{}, friendly("Tipo de lista de peças inválido. Use Cavalo ou Carreta.")
		}
		if in.ExecutorMode == "" {
			in.ExecutorMode = "trigger"
		}
		if in.DetailOwnerType == "" {
			in.DetailOwnerType = "responsible"
		}
		if in.DetailOwnerType != "responsible" && in.DetailOwnerType != "executor" {
			return SetupCategory{}, friendly("Escolha quem irá detalhar a O.S: o responsável ou o executor.")
		}
		seen := map[string]bool{}
		var uniq []string
		for _, u := range in.ExecutorUserIDs {
			u = strings.TrimSpace(u)
			if _, e := uuid.Parse(u); e != nil {
				return SetupCategory{}, friendly("Executor precisa ser um usuário ativo desta empresa.")
			}
			if !seen[u] {
				seen[u] = true
				uniq = append(uniq, u)
			}
		}
		in.ExecutorUserIDs = uniq
		switch in.ExecutorMode {
		case "trigger":
			in.ExecutorUserIDs, in.FirstAccept = nil, false
		case "specific":
			if len(uniq) != 1 {
				return SetupCategory{}, friendly("Selecione o executor.")
			}
			in.FirstAccept = false
		case "group":
			if len(uniq) == 0 {
				return SetupCategory{}, friendly("Selecione os executores.")
			}
		default:
			return SetupCategory{}, friendly("Escolha como definir o executor.")
		}
		in.ResponsibleID = strings.TrimSpace(in.ResponsibleID)
		if in.DetailOwnerType == "executor" {
			in.ResponsibleID = ""
		}
	}
	var out SetupCategory
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, _, _, err := categoryUsage(ctx, tx, cid); err != nil {
			return err
		}
		for _, u := range in.ExecutorUserIDs {
			if err := requireActiveMember(ctx, tx, scope, u, "O executor"); err != nil {
				return err
			}
		}
		if err := requireActiveMember(ctx, tx, scope, in.ResponsibleID, "O responsável"); err != nil {
			return err
		}
		mode := in.ExecutorMode
		if mode == "" {
			mode = "trigger"
		}
		detail := in.DetailOwnerType
		if detail == "" {
			detail = "responsible"
		}
		ids := in.ExecutorUserIDs
		if ids == nil {
			ids = []string{}
		}
		if _, err := tx.Exec(ctx, `
			update os_setup_categories set rule_enabled = $2, part_list_type = nullif($3,''), executor_mode = $4,
			  executor_user_ids = $5::uuid[], first_accept = $6, detail_owner_type = $7,
			  responsible_id = nullif($8,'')::uuid, updated_at = now()
			where id = $1::uuid`, cid, in.Enabled, in.PartListType, mode, ids, in.FirstAccept, detail, in.ResponsibleID); err != nil {
			return mapWriteError(err)
		}
		list, err := loadCategories(ctx, tx, ` where c.id = $1::uuid`, cid)
		if err != nil || len(list) == 0 {
			return err
		}
		out = list[0]
		return nil
	})
	return out, err
}

// ---------- funções para as telas e fluxos de O.S. ----------

// ValidateCategoryTx confere a categoria de um apontamento. Empresa sem nenhuma categoria cadastrada:
// devolve o texto como veio (comportamento de sempre). Com categorias: só aceita uma ativa
// (sem diferenciar maiúsculas) e devolve o nome exato cadastrado.
func ValidateCategoryTx(ctx context.Context, tx pgx.Tx, category string) (string, error) {
	category = strings.TrimSpace(category)
	var total int
	if err := tx.QueryRow(ctx, `select count(*) from os_setup_categories`).Scan(&total); err != nil {
		return "", err
	}
	if total == 0 {
		return category, nil
	}
	var name string
	err := tx.QueryRow(ctx, `select name from os_setup_categories where active and lower(btrim(name)) = lower(btrim($1))`, category).Scan(&name)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", friendly("Categoria inválida. Escolha uma das categorias cadastradas na configuração de Ordem de Serviço.")
	}
	return name, err
}

// ValidateCategory é ValidateCategoryTx numa transação própria.
func (s *Service) ValidateCategory(ctx context.Context, scope kxdb.Scope, category string) (string, error) {
	var out string
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = ValidateCategoryTx(ctx, tx, category)
		return err
	})
	return out, err
}

// CategoryPartListType devolve "cavalo", "carreta" ou "" (sem regra ou sem tipo) da categoria.
func (s *Service) CategoryPartListType(ctx context.Context, scope kxdb.Scope, category string) (string, error) {
	var out string
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			select coalesce(part_list_type, '') from os_setup_categories
			 where rule_enabled and lower(btrim(name)) = lower(btrim($1))`, category).Scan(&out)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		return err
	})
	return out, err
}

// TreatmentForm devolve o formulário de tratativa da empresa (id vazio = não configurado).
func (s *Service) TreatmentForm(ctx context.Context, scope kxdb.Scope) (id, name string, err error) {
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var i, n *string
		e := tx.QueryRow(ctx, `
			select s.treatment_form_id::text, t.name from os_setup s
			left join checklist_templates t on t.id = s.treatment_form_id`).Scan(&i, &n)
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		if e != nil {
			return e
		}
		if i != nil {
			id = *i
		}
		if n != nil {
			name = *n
		}
		return nil
	})
	return id, name, err
}

// RuleApplication descreve o que ApplyCategoryRule fez.
type RuleApplication struct {
	Applied        bool     `json:"applied"`          // a categoria tinha regra própria
	Mode           string   `json:"mode"`             // trigger | specific | group
	ExecutorID     string   `json:"executor_id"`      // preenchido quando o executor foi definido
	ResponsibleID  string   `json:"responsible_id"`   // preenchido quando o responsável foi definido
	AuctionOpen    bool     `json:"auction_open"`     // leilão aberto: candidatos registrados
	CandidateIDs   []string `json:"candidate_ids"`    // candidatos do leilão
	DetailBy       string   `json:"detail_by"`        // responsible | executor
	PartListType   string   `json:"part_list_type"`   // cavalo | carreta | ""
	ExecutorByHand bool     `json:"executor_by_hand"` // true: grupo sem leilão — definir no detalhamento da O.S.
}

// ApplyCategoryRule aplica a regra da categoria da O.S. (service_orders.category) à O.S. indicada:
//   - usuário específico → define o executor (se ainda não houver);
//   - grupo com leilão → registra os candidatos; AcceptAuction faz o primeiro que aceitar virar executor;
//   - grupo sem leilão → nada automático (ExecutorByHand);
//   - gatilho → nada aqui (quem dispara decide);
//   - responsável fixo da regra → define o responsável (se ainda não houver).
//
// Sem regra para a categoria, não faz nada. Pode ser chamada de novo sem duplicar nada.
func (s *Service) ApplyCategoryRule(ctx context.Context, scope kxdb.Scope, orderID string) (RuleApplication, error) {
	var out RuleApplication
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = ApplyCategoryRuleTx(ctx, tx, scope, orderID)
		return err
	})
	return out, err
}

// ApplyCategoryRuleTx é a versão para chamar dentro da transação que cria a O.S.
func ApplyCategoryRuleTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string) (RuleApplication, error) {
	out := RuleApplication{CandidateIDs: []string{}}
	oid, err := parseID(orderID)
	if err != nil {
		return out, err
	}
	var category string
	var executorID, responsibleID *string
	if err := tx.QueryRow(ctx, `select category, executor_id::text, responsible_id::text from service_orders where id = $1::uuid for update`, oid).
		Scan(&category, &executorID, &responsibleID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return out, ErrNotFound
		}
		return out, err
	}
	var rule struct {
		part, mode, detail string
		execs              []string
		first              bool
		responsible        *string
	}
	err = tx.QueryRow(ctx, `
		select coalesce(part_list_type, ''), executor_mode, executor_user_ids::text[], first_accept, detail_owner_type, responsible_id::text
		  from os_setup_categories where rule_enabled and lower(btrim(name)) = lower(btrim($1))`, category).
		Scan(&rule.part, &rule.mode, &rule.execs, &rule.first, &rule.detail, &rule.responsible)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, nil
	}
	if err != nil {
		return out, err
	}
	out.Applied, out.Mode, out.DetailBy, out.PartListType = true, rule.mode, rule.detail, rule.part

	if rule.responsible != nil && responsibleID == nil {
		if _, err := tx.Exec(ctx, `update service_orders set responsible_id = $2::uuid, updated_at = now() where id = $1::uuid`, oid, *rule.responsible); err != nil {
			return out, mapWriteError(err)
		}
		out.ResponsibleID = *rule.responsible
		if err := insertHistory(ctx, tx, scope, oid, "", "responsible_assigned", "", *rule.responsible, "Regra da categoria "+category); err != nil {
			return out, err
		}
	}
	switch rule.mode {
	case "specific":
		if len(rule.execs) == 1 && executorID == nil {
			if _, err := tx.Exec(ctx, `update service_orders set executor_id = $2::uuid, updated_at = now() where id = $1::uuid`, oid, rule.execs[0]); err != nil {
				return out, mapWriteError(err)
			}
			out.ExecutorID = rule.execs[0]
			if err := insertHistory(ctx, tx, scope, oid, "", "executor_assigned", "", rule.execs[0], "Regra da categoria "+category); err != nil {
				return out, err
			}
		}
	case "group":
		if !rule.first {
			out.ExecutorByHand = true
			break
		}
		if executorID != nil {
			break
		}
		for _, u := range rule.execs {
			if _, err := tx.Exec(ctx, `
				insert into os_auction_candidates (tenant_id, service_order_id, user_id) values ($1::uuid, $2::uuid, $3::uuid)
				on conflict do nothing`, scope.TenantID.String(), oid, u); err != nil {
				return out, mapWriteError(err)
			}
			out.CandidateIDs = append(out.CandidateIDs, u)
		}
		out.AuctionOpen = len(out.CandidateIDs) > 0
		if out.AuctionOpen {
			if err := insertHistory(ctx, tx, scope, oid, "", "auction_opened", "", "", "Leilão aberto pela regra da categoria "+category); err != nil {
				return out, err
			}
		}
	}
	return out, nil
}

// Auction descreve o leilão de uma O.S.
type Auction struct {
	Open       bool        `json:"open"`
	Candidates []SetupUser `json:"candidates"`
	AcceptedBy string      `json:"accepted_by"`
	CanAccept  bool        `json:"can_accept"` // o usuário que consulta pode aceitar agora
}

func (s *Service) GetAuction(ctx context.Context, scope kxdb.Scope, orderID string) (Auction, error) {
	oid, err := parseID(orderID)
	if err != nil {
		return Auction{}, err
	}
	out := Auction{Candidates: []SetupUser{}}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var executor *string
		if err := tx.QueryRow(ctx, `select executor_id::text from service_orders where id = $1::uuid`, oid).Scan(&executor); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		rows, err := tx.Query(ctx, `
			select c.user_id::text, u.name, c.accepted_at is not null from os_auction_candidates c
			join users u on u.id = c.user_id where c.service_order_id = $1::uuid order by u.name`, oid)
		if err != nil {
			return err
		}
		defer rows.Close()
		accepted := false
		me := false
		for rows.Next() {
			var u SetupUser
			var acc bool
			if err := rows.Scan(&u.ID, &u.Name, &acc); err != nil {
				return err
			}
			out.Candidates = append(out.Candidates, u)
			if acc {
				accepted = true
				out.AcceptedBy = u.ID
			}
			if u.ID == scope.UserID.String() {
				me = true
			}
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Open = len(out.Candidates) > 0 && !accepted && executor == nil
		out.CanAccept = out.Open && me
		return nil
	})
	return out, err
}

// AcceptAuction: o candidato que chegar primeiro vira executor. A linha da O.S. é travada, então
// duas pessoas aceitando ao mesmo tempo nunca viram as duas executoras: a segunda recebe o aviso.
func (s *Service) AcceptAuction(ctx context.Context, scope kxdb.Scope, orderID string) (ServiceOrderItem, error) {
	oid, err := parseID(orderID)
	if err != nil {
		return ServiceOrderItem{}, err
	}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var executor *string
		var step string
		if err := tx.QueryRow(ctx, `select executor_id::text, step from service_orders where id = $1::uuid for update`, oid).Scan(&executor, &step); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		var mine, anyAccepted bool
		if err := tx.QueryRow(ctx, `
			select exists (select 1 from os_auction_candidates where service_order_id = $1::uuid and user_id = $2::uuid),
			       exists (select 1 from os_auction_candidates where service_order_id = $1::uuid and accepted_at is not null)`,
			oid, scope.UserID.String()).Scan(&mine, &anyAccepted); err != nil {
			return err
		}
		if !mine {
			return friendly("Você não está entre as pessoas que podem aceitar esta O.S.")
		}
		if anyAccepted || executor != nil {
			return friendly("Esta O.S. já foi aceita por outra pessoa.")
		}
		if step == "completed" || step == "cancelled" {
			return friendly(stepClosedMessage(step))
		}
		if _, err := tx.Exec(ctx, `update os_auction_candidates set accepted_at = now() where service_order_id = $1::uuid and user_id = $2::uuid`, oid, scope.UserID.String()); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update service_orders set executor_id = $2::uuid, updated_at = now() where id = $1::uuid`, oid, scope.UserID.String()); err != nil {
			return err
		}
		return insertHistory(ctx, tx, scope, oid, "", "auction_accepted", "", scope.UserID.String(), "Aceitou a O.S. no leilão")
	})
	if err != nil {
		return ServiceOrderItem{}, err
	}
	d, err := s.GetServiceOrderDetail(ctx, scope, oid)
	return d.Order, err
}

// DetailOwnerOfOrder devolve o usuário que detalha a O.S. conforme a regra da categoria
// ("" = ninguém definido ainda): o executor quando a regra diz "Executor", senão o responsável.
// Sem regra na categoria, devolve o responsável da O.S.
func (s *Service) DetailOwnerOfOrder(ctx context.Context, scope kxdb.Scope, orderID string) (string, error) {
	oid, err := parseID(orderID)
	if err != nil {
		return "", err
	}
	var out string
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var executor, responsible *string
		var category string
		if err := tx.QueryRow(ctx, `select category, executor_id::text, responsible_id::text from service_orders where id = $1::uuid`, oid).
			Scan(&category, &executor, &responsible); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		detail := "responsible"
		if err := tx.QueryRow(ctx, `select detail_owner_type from os_setup_categories where rule_enabled and lower(btrim(name)) = lower(btrim($1))`, category).Scan(&detail); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		pick := responsible
		if detail == "executor" {
			pick = executor
		}
		if pick != nil {
			out = *pick
		}
		return nil
	})
	return out, err
}
