package catalog

// Templates — GET/POST /templates, POST /templates/{id}/versions,
// PATCH /templates/{id}/versions/{v}, POST .../publish, POST .../archive e
// GET /nc-categories. Máquina de estados da Parte 3.3: uma draft e uma
// published por template; publicar marca a anterior como superseded (que
// continua aceita na ingestão), atualiza current_version e emite
// template.published.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

var emptySchema = []byte(`{"sections":[]}`)

// ListTemplates — GET /templates: qualquer papel autenticado no tenant.
func (h *API) ListTemplates(ctx context.Context, request genapi.ListTemplatesRequestObject) (genapi.ListTemplatesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListTemplates401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	cursor, err := parseCursor(request.Params.Cursor)
	if err != nil {
		return genapi.ListTemplatesdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 400, Body: problemOf(err)}, nil
	}
	limit := pageLimit(request.Params.Limit)
	params := dbgen.ListTemplatesParams{TenantID: p.ActiveTenantID, Cursor: cursor, Lim: int32(limit)}
	if request.Params.Status != nil {
		params.Status = pgtype.Text{String: string(*request.Params.Status), Valid: true}
	}
	page := genapi.TemplatePage{Items: []genapi.Template{}}
	err = h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListTemplates(ctx, params)
		if err != nil {
			return fmt.Errorf("templates: listar: %w", err)
		}
		for _, t := range rows {
			page.Items = append(page.Items, mapTemplate(t))
		}
		if err := enrichTemplates(ctx, q, p.ActiveTenantID, page.Items); err != nil {
			return err
		}
		if len(rows) == limit {
			next := rows[len(rows)-1].ID.String()
			page.NextCursor = &next
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list templates: %w", err)
	}
	return genapi.ListTemplates200JSONResponse(page), nil
}

// enrichTemplates preenche description, checklists_last_30d e has_draft da lista
// de formulários com UMA consulta agregada para a página inteira (sem N+1).
func enrichTemplates(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, items []genapi.Template) error {
	if len(items) == 0 {
		return nil
	}
	ids := make([]uuid.UUID, len(items))
	for i, t := range items {
		ids[i] = t.Id
	}
	extras, err := q.ListTemplateExtras(ctx, dbgen.ListTemplateExtrasParams{TenantID: tenantID, TemplateIds: ids})
	if err != nil {
		return fmt.Errorf("templates: extras da lista: %w", err)
	}
	byID := make(map[uuid.UUID]dbgen.ListTemplateExtrasRow, len(extras))
	for _, e := range extras {
		byID[e.TemplateID] = e
	}
	for i := range items {
		if e, ok := byID[items[i].Id]; ok {
			applyTemplateExtras(&items[i], e)
		}
	}
	return nil
}

func applyTemplateExtras(t *genapi.Template, e dbgen.ListTemplateExtrasRow) {
	desc := e.Description
	count := int(e.ChecklistsLast30d)
	draft := e.HasDraft
	t.Description = &desc
	t.ChecklistsLast30d = &count
	t.HasDraft = &draft
}

const maxTemplateNameLen = 120

// validateTemplateName apara o nome do formulário e valida presença e limite de caracteres,
// devolvendo o nome aparado e, quando inválido, a mensagem em português para a pessoa.
func validateTemplateName(raw string) (string, string) {
	name := strings.TrimSpace(raw)
	if name == "" {
		return "", "Informe o nome do formulário."
	}
	if utf8.RuneCountInString(name) > maxTemplateNameLen {
		return "", fmt.Sprintf("O nome do formulário pode ter no máximo %d caracteres.", maxTemplateNameLen)
	}
	return name, ""
}

// CreateTemplate — POST /templates (admin): nasce active, current_version 0.
func (h *API) CreateTemplate(ctx context.Context, request genapi.CreateTemplateRequestObject) (genapi.CreateTemplateResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateTemplate401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.CreateTemplate403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.CreateTemplate400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	name, nameErr := validateTemplateName(request.Body.Name)
	if nameErr != "" {
		prob := problemOf(fieldErr("name", nameErr))
		prob.Detail = &nameErr
		return genapi.CreateTemplate400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(prob)}, nil
	}
	var tmpl dbgen.ChecklistTemplate
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.CreateTemplate(ctx, dbgen.CreateTemplateParams{
			TenantID: p.ActiveTenantID,
			Name:     name,
			Kind:     string(request.Body.Kind),
		})
		if err != nil {
			return fmt.Errorf("templates: criar: %w", err)
		}
		tmpl = t
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_create", "template", t.ID,
			map[string]any{"name": t.Name, "kind": t.Kind}, remoteIP(ctx))
	})
	if err != nil {
		return nil, fmt.Errorf("handler create template: %w", err)
	}
	return genapi.CreateTemplate201JSONResponse(mapTemplate(tmpl)), nil
}

// ListTemplateVersions — GET /templates/{id}/versions: qualquer papel
// autenticado no tenant (mesma regra de GET /templates). Devolve TODAS as
// versões, da mais nova para a mais antiga — é por aqui que o editor reabre um
// rascunho existente (inclusive o de um formulário importado) em vez de tentar
// criar outro.
func (h *API) ListTemplateVersions(ctx context.Context, request genapi.ListTemplateVersionsRequestObject) (genapi.ListTemplateVersionsResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListTemplateVersions401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	list := genapi.TemplateVersionList{Items: []genapi.TemplateVersion{}}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("templates: ler: %w", err)
		}
		rows, err := q.ListTemplateVersions(ctx, t.ID)
		if err != nil {
			return fmt.Errorf("templates: listar versões: %w", err)
		}
		for _, v := range rows {
			list.Items = append(list.Items, mapTemplateVersion(v))
		}
		return nil
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.ListTemplateVersions404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler list template versions: %w", err)
	}
	return genapi.ListTemplateVersions200JSONResponse(list), nil
}

// CreateTemplateVersion — POST /templates/{id}/versions (admin): cria a
// única draft (uma por template — 409 se já houver), copiando o schema da
// published quando existir; template archived → 409.
func (h *API) CreateTemplateVersion(ctx context.Context, request genapi.CreateTemplateVersionRequestObject) (genapi.CreateTemplateVersionResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.CreateTemplateVersion401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.CreateTemplateVersion403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var version dbgen.ChecklistTemplateVersion
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("templates: ler: %w", err)
		}
		if t.Status == "archived" {
			return ErrConflict
		}
		if _, err := q.GetTemplateDraft(ctx, t.ID); err == nil {
			return ErrConflict // one_draft_per_template
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("templates: draft atual: %w", err)
		}
		maxV, err := q.GetTemplateMaxVersion(ctx, t.ID)
		if err != nil {
			return fmt.Errorf("templates: max version: %w", err)
		}
		schema := emptySchema
		if pub, err := q.GetTemplatePublished(ctx, t.ID); err == nil {
			schema = pub.Schema
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("templates: published atual: %w", err)
		}
		v, err := q.CreateTemplateVersion(ctx, dbgen.CreateTemplateVersionParams{
			TenantID:   p.ActiveTenantID,
			TemplateID: t.ID,
			Version:    maxV + 1,
			Status:     "draft",
			Schema:     schema,
		})
		if err != nil {
			if isUniqueViolation(err) {
				return ErrConflict
			}
			return fmt.Errorf("templates: criar versão: %w", err)
		}
		version = v
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_version_create", "template", t.ID,
			map[string]any{"version": v.Version}, remoteIP(ctx))
	})
	if err != nil {
		switch {
		case errors.Is(err, ErrNotFound):
			return genapi.CreateTemplateVersion404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.CreateTemplateVersion409ApplicationProblemPlusJSONResponse(
				problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler create template version: %w", err)
	}
	return genapi.CreateTemplateVersion201JSONResponse(mapTemplateVersion(version)), nil
}

// validateTemplateSchema — estrutura e enumerações da Parte 8.3 + SPEC de
// paridade §4: carrega do banco os conjuntos de códigos válidos (categorias de
// NC e campos customizados de veículo do tenant) e delega a validação
// estrutural pura a validateSchemaStructure. requireSection=true (publish)
// exige ao menos uma seção.
func validateTemplateSchema(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, s genapi.TemplateSchema, requireSection bool) error {
	cats, err := q.ListNCCategories(ctx, tenantID)
	if err != nil {
		return fmt.Errorf("templates: nc categories: %w", err)
	}
	ncCodes := make(map[string]bool, len(cats))
	for _, c := range cats {
		ncCodes[c.Code] = true
	}
	fieldCodes, err := q.ListVehicleCustomFieldCodes(ctx, tenantID)
	if err != nil {
		return fmt.Errorf("templates: campos customizados: %w", err)
	}
	vehicleFields := make(map[string]bool, len(fieldCodes))
	for _, c := range fieldCodes {
		vehicleFields[c] = true
	}
	if fields := validateSchemaStructure(s, ncCodes, vehicleFields, requireSection); len(fields) > 0 {
		return &ValidationError{Fields: fields}
	}
	return nil
}

func fe(field, msg string) genapi.FieldError { return genapi.FieldError{Field: field, Message: msg} }

// Limites de tamanho do rascunho (estrutura mínima): protegem o banco e a tela
// sem exigir que o formulário esteja pronto.
const (
	maxDraftSections     = 200
	maxDraftItems        = 1000
	maxDraftOptions      = 200
	maxDraftAppointments = 200
	maxDraftCodeLen      = 200
	maxDraftLabelLen     = 1000
)

// validateDraftStructure é a validação do PATCH de um RASCUNHO: só a estrutura
// mínima (tipos conhecidos, enumerações do próprio schema, limites de tamanho e
// códigos não repetidos quando preenchidos). Rótulo/código vazios, opções
// faltando, saltos, categorias de NC, campos customizados etc. ficam para a
// publicação (validateSchemaStructure com requireSection=true): rascunho nunca
// chega ao aplicativo, ao link de preenchimento nem à ingestão.
func validateDraftStructure(s genapi.TemplateSchema) []genapi.FieldError {
	var errs []genapi.FieldError
	add := func(field, msg string) { errs = append(errs, fe(field, msg)) }
	tooLong := func(field, value string, limit int) {
		if len([]rune(value)) > limit {
			add(field, fmt.Sprintf("passa de %d caracteres", limit))
		}
	}
	if len(s.Sections) > maxDraftSections {
		add("sections", fmt.Sprintf("no máximo %d seções por formulário", maxDraftSections))
		return errs
	}
	total := 0
	for _, sec := range s.Sections {
		total += len(sec.Items)
	}
	if total > maxDraftItems {
		add("sections", fmt.Sprintf("no máximo %d itens por formulário", maxDraftItems))
		return errs
	}
	sectionCodes := map[string]bool{}
	itemCodes := map[string]bool{}
	for si, sec := range s.Sections {
		sf := fmt.Sprintf("sections[%d]", si)
		tooLong(sf+".code", sec.Code, maxDraftCodeLen)
		tooLong(sf+".label", sec.Label, maxDraftLabelLen)
		if sec.Code != "" {
			if sectionCodes[sec.Code] {
				add(sf+".code", "código de seção duplicado")
			}
			sectionCodes[sec.Code] = true
		}
		for ii, item := range sec.Items {
			f := fmt.Sprintf("%s.items[%d]", sf, ii)
			tooLong(f+".code", item.Code, maxDraftCodeLen)
			tooLong(f+".label", item.Label, maxDraftLabelLen)
			if item.Code != "" {
				if itemCodes[item.Code] {
					add(f+".code", "código de item duplicado")
				}
				itemCodes[item.Code] = true
			}
			if !validItemTypes[item.Type] {
				add(f+".type", "tipo inválido")
			}
			errs = append(errs, draftOptionErrors(f, item)...)
		}
	}
	if s.Settings != nil && s.Settings.Presentation != nil {
		switch *s.Settings.Presentation {
		case "sections", "one_per_screen":
		default:
			add("settings.presentation", "apresentação inválida (use sections ou one_per_screen)")
		}
	}
	if s.Settings != nil && s.Settings.TimePeriods != nil {
		for pi, tp := range *s.Settings.TimePeriods {
			if !weekDays[tp.WeekDay] {
				add(fmt.Sprintf("settings.time_periods[%d].week_day", pi), "dia da semana inválido")
			}
		}
	}
	return errs
}

// draftOptionErrors confere limites e códigos repetidos das opções e dos
// apontamentos de um item do rascunho.
func draftOptionErrors(f string, item genapi.TemplateItemDef) []genapi.FieldError {
	var errs []genapi.FieldError
	check := func(list string, n, limit int, code func(i int) string, label func(i int) string, what, one string) {
		if n > limit {
			errs = append(errs, fe(f+list, fmt.Sprintf("no máximo %d %s por item", limit, what)))
			return
		}
		seen := map[string]bool{}
		for i := 0; i < n; i++ {
			c := code(i)
			ef := fmt.Sprintf("%s%s[%d]", f, list, i)
			if len([]rune(c)) > maxDraftCodeLen {
				errs = append(errs, fe(ef+".code", fmt.Sprintf("passa de %d caracteres", maxDraftCodeLen)))
			}
			if len([]rune(label(i))) > maxDraftLabelLen {
				errs = append(errs, fe(ef+".label", fmt.Sprintf("passa de %d caracteres", maxDraftLabelLen)))
			}
			if c == "" {
				continue
			}
			if seen[c] {
				errs = append(errs, fe(ef+".code", "código de "+one+" duplicado"))
			}
			seen[c] = true
		}
	}
	if item.Options != nil {
		o := *item.Options
		check(".options", len(o), maxDraftOptions, func(i int) string { return o[i].Code }, func(i int) string { return o[i].Label }, "opções", "opção")
	}
	if item.Config != nil && item.Config.Appointments != nil {
		a := *item.Config.Appointments
		check(".config.appointments", len(a), maxDraftAppointments, func(i int) string { return a[i].Code }, func(i int) string { return a[i].Label }, "apontamentos", "apontamento")
	}
	return errs
}

// classes de tipo (SPEC §1) usadas pela validação de publicação.
var (
	numericTypes = map[genapi.ItemType]bool{genapi.Number: true, genapi.Decimal: true,
		genapi.Currency: true, genapi.HourMeter: true, genapi.Rating: true}
	textTypes = map[genapi.ItemType]bool{genapi.Text: true, genapi.LongText: true,
		genapi.EmailAddress: true, genapi.ScanCode: true, genapi.PlateChassis: true,
		genapi.SelectPlate: true, genapi.DateOnly: true, genapi.DateTime: true, genapi.TimeOnly: true}
	singleChoiceTypes = map[genapi.ItemType]bool{genapi.SingleChoice: true, genapi.Dropdown: true,
		genapi.OsCategory: true}
	// todos os tipos válidos (enumeração do contrato)
	validItemTypes = map[genapi.ItemType]bool{
		genapi.OkNok: true, genapi.OkNokNa: true, genapi.Photo: true, genapi.Signature: true,
		genapi.MultipleChoice: true, genapi.OsAppointment: true, genapi.PartItems: true,
		genapi.ChangeOperation: true, genapi.Video: true, genapi.Attachment: true,
		genapi.Intro: true, genapi.Conclusion: true, genapi.Preview: true,
	}
	weekDays = map[string]bool{"monday": true, "tuesday": true, "wednesday": true,
		"thursday": true, "friday": true, "saturday": true, "sunday": true}
)

func init() {
	for _, m := range []map[genapi.ItemType]bool{numericTypes, textTypes, singleChoiceTypes} {
		for t := range m {
			validItemTypes[t] = true
		}
	}
}

// validateSchemaStructure é a validação PURA (sem banco) do schema: recebe os
// códigos válidos de categorias de NC e de campos customizados de veículo.
// Devolve os erros no padrão FieldError (vazio = válido).
func validateSchemaStructure(s genapi.TemplateSchema, ncCodes, vehicleFieldCodes map[string]bool, requireSection bool) []genapi.FieldError {
	var errs []genapi.FieldError
	add := func(field, msg string) { errs = append(errs, fe(field, msg)) }
	if requireSection && len(s.Sections) == 0 {
		add("sections", "ao menos uma seção é obrigatória")
	}

	// ordem achatada (para salto só para frente)
	flatPos := map[string]int{}
	pos := 0
	for _, sec := range s.Sections {
		for _, item := range sec.Items {
			if _, dup := flatPos[item.Code]; !dup {
				flatPos[item.Code] = pos
			}
			pos++
		}
	}
	checkJump := func(field string, target *string, from int) {
		if target == nil || *target == "" || *target == checklistEnd {
			return
		}
		to, ok := flatPos[*target]
		switch {
		case !ok:
			add(field, "item de destino inexistente")
		case to <= from:
			add(field, "o salto só pode ir para um item posterior")
		}
	}

	sectionCodes := map[string]bool{}
	itemCodes := map[string]bool{}
	intros, conclusions := 0, 0
	cur := -1
	for si, sec := range s.Sections {
		sf := fmt.Sprintf("sections[%d]", si)
		if sec.Code == "" {
			add(sf+".code", "código obrigatório")
		} else if sectionCodes[sec.Code] {
			add(sf+".code", "código de seção duplicado")
		}
		sectionCodes[sec.Code] = true
		if sec.Label == "" {
			add(sf+".label", "rótulo obrigatório")
		}
		for ii, item := range sec.Items {
			cur++
			f := fmt.Sprintf("%s.items[%d]", sf, ii)
			if item.Code == "" {
				add(f+".code", "código obrigatório")
			} else if itemCodes[item.Code] {
				add(f+".code", "código de item duplicado")
			}
			itemCodes[item.Code] = true
			if item.Label == "" {
				add(f+".label", "rótulo obrigatório")
			}
			if !validItemTypes[item.Type] {
				add(f+".type", "tipo inválido")
			}
			if item.Severity != nil {
				switch *item.Severity {
				case genapi.Low, genapi.Medium, genapi.High, genapi.Critical:
				default:
					add(f+".severity", "severidade inválida")
				}
			}
			if item.NcCategoryCode != nil && *item.NcCategoryCode != "" && !ncCodes[*item.NcCategoryCode] {
				add(f+".nc_category_code", "categoria de NC inexistente")
			}
			switch item.Type {
			case genapi.Intro:
				intros++
				if intros > 1 {
					add(f+".type", "no máximo um item intro por schema")
				}
			case genapi.Conclusion:
				conclusions++
				if conclusions > 1 {
					add(f+".type", "no máximo um item conclusion por schema")
				}
			}

			checkJump(f+".next_item_code", item.NextItemCode, cur)
			validateOptions(f, item, cur, ncCodes, add, checkJump)
			validateConfig(f, item, add)

			if item.UpdateCustomFieldCode != nil && *item.UpdateCustomFieldCode != "" {
				code := *item.UpdateCustomFieldCode
				if !numericTypes[item.Type] && !textTypes[item.Type] && !singleChoiceTypes[item.Type] {
					add(f+".update_custom_field_code", "só é permitido em tipos numérico, texto ou escolha única")
				} else if code != "odometer_km" && !vehicleFieldCodes[code] {
					add(f+".update_custom_field_code", "campo customizado de veículo inexistente")
				}
			}
			if item.Confidential != nil && *item.Confidential {
				legacy := item.Type == genapi.OkNok || item.Type == genapi.OkNokNa
				if !numericTypes[item.Type] && !textTypes[item.Type] && !legacy &&
					item.Type != genapi.Photo && item.Type != genapi.Signature {
					add(f+".confidential", "item sigiloso só é permitido em tipos numérico, texto, foto ou assinatura")
				}
			}
		}
	}

	if s.Settings != nil && s.Settings.Presentation != nil {
		switch *s.Settings.Presentation {
		case "sections", "one_per_screen":
		default:
			add("settings.presentation", "apresentação inválida (use sections ou one_per_screen)")
		}
	}

	if s.Settings != nil && s.Settings.TimePeriods != nil {
		for pi, tp := range *s.Settings.TimePeriods {
			pf := fmt.Sprintf("settings.time_periods[%d]", pi)
			if !weekDays[tp.WeekDay] {
				add(pf+".week_day", "dia da semana inválido")
			}
			for hi, h := range tp.Hours {
				if h.From >= h.To {
					add(fmt.Sprintf("%s.hours[%d]", pf, hi), "o início deve ser anterior ao fim")
				}
			}
		}
	}
	return errs
}

// checklistEnd é o alvo de salto que encerra o checklist (SPEC §3).
const checklistEnd = "$end"

func validateOptions(f string, item genapi.TemplateItemDef, cur int, ncCodes map[string]bool,
	add func(field, msg string), checkJump func(field string, target *string, from int)) {
	hasOptions := item.Options != nil && len(*item.Options) > 0
	useAsBlock := item.Config != nil && item.Config.UseAsBlock != nil && *item.Config.UseAsBlock
	switch {
	case item.Type == genapi.OsCategory && useAsBlock:
		if item.Config.FixedCategoryCode == nil || !ncCodes[*item.Config.FixedCategoryCode] {
			add(f+".config.fixed_category_code", "categoria de NC fixa obrigatória e existente em os_category usado como bloco")
		}
		if hasOptions {
			add(f+".options", "os_category usado como bloco não aceita opções")
		}
	case item.Type == genapi.SingleChoice || item.Type == genapi.Dropdown ||
		item.Type == genapi.MultipleChoice || item.Type == genapi.OsCategory:
		if !hasOptions {
			add(f+".options", "ao menos uma opção é obrigatória")
		}
	}
	if item.Options == nil {
		return
	}
	seen := map[string]bool{}
	for oi, opt := range *item.Options {
		of := fmt.Sprintf("%s.options[%d]", f, oi)
		if opt.Code == "" {
			add(of+".code", "código obrigatório")
		} else if seen[opt.Code] {
			add(of+".code", "código de opção duplicado")
		}
		seen[opt.Code] = true
		if opt.Label == "" {
			add(of+".label", "rótulo obrigatório")
		}
		if item.Type == genapi.MultipleChoice && opt.NextItemCode != nil && *opt.NextItemCode != "" {
			add(of+".next_item_code", "salto por opção não é permitido em multiple_choice")
			continue
		}
		checkJump(of+".next_item_code", opt.NextItemCode, cur)
	}
}

func validateConfig(f string, item genapi.TemplateItemDef, add func(field, msg string)) {
	cfg := item.Config
	if cfg == nil {
		if item.Type == genapi.OsAppointment {
			add(f+".config.appointments", "ao menos um apontamento é obrigatório (ou allow_dynamic_appointments)")
		}
		return
	}
	if cfg.MinLength != nil && cfg.MaxLength != nil && *cfg.MinLength > *cfg.MaxLength {
		add(f+".config.min_length", "min_length não pode ser maior que max_length")
	}
	if cfg.MediaLimit != nil && (*cfg.MediaLimit < 1 || *cfg.MediaLimit > 5) {
		add(f+".config.media_limit", "media_limit deve estar entre 1 e 5")
	}
	if cfg.MediaMin != nil {
		switch item.Type {
		case genapi.Photo, genapi.Video, genapi.Attachment, genapi.PlateChassis:
			if *cfg.MediaMin < 1 || *cfg.MediaMin > 5 {
				add(f+".config.media_min", "media_min deve estar entre 1 e 5")
			} else if cfg.MediaLimit != nil && *cfg.MediaMin > *cfg.MediaLimit {
				add(f+".config.media_min", "media_min não pode ser maior que media_limit")
			}
		default:
			add(f+".config.media_min", "media_min só vale em photo, video, attachment e plate_chassis")
		}
	}
	if item.Type == genapi.OsAppointment {
		dynamic := cfg.AllowDynamicAppointments != nil && *cfg.AllowDynamicAppointments
		n := 0
		if cfg.Appointments != nil {
			n = len(*cfg.Appointments)
		}
		if n == 0 && !dynamic {
			add(f+".config.appointments", "ao menos um apontamento é obrigatório (ou allow_dynamic_appointments)")
		}
		if cfg.Appointments != nil {
			seen := map[string]bool{}
			for ai, ap := range *cfg.Appointments {
				af := fmt.Sprintf("%s.config.appointments[%d]", f, ai)
				if ap.Code == "" {
					add(af+".code", "código obrigatório")
				} else if seen[ap.Code] {
					add(af+".code", "código de apontamento duplicado")
				}
				seen[ap.Code] = true
				if ap.Label == "" {
					add(af+".label", "rótulo obrigatório")
				}
			}
		}
	}
}

// loadDraft localiza a versão (id, v) do template validando o estado draft.
func loadDraft(ctx context.Context, q *dbgen.Queries, templateID uuid.UUID, v int) (dbgen.ChecklistTemplateVersion, error) {
	if _, err := q.GetTemplate(ctx, templateID); errors.Is(err, pgx.ErrNoRows) {
		return dbgen.ChecklistTemplateVersion{}, ErrNotFound
	} else if err != nil {
		return dbgen.ChecklistTemplateVersion{}, fmt.Errorf("templates: ler: %w", err)
	}
	ver, err := q.GetTemplateVersion(ctx, dbgen.GetTemplateVersionParams{TemplateID: templateID, Version: int32(v)})
	if errors.Is(err, pgx.ErrNoRows) {
		return dbgen.ChecklistTemplateVersion{}, ErrNotFound
	} else if err != nil {
		return dbgen.ChecklistTemplateVersion{}, fmt.Errorf("templates: ler versão: %w", err)
	}
	if ver.Status != "draft" {
		return dbgen.ChecklistTemplateVersion{}, ErrConflict
	}
	return ver, nil
}

// UpdateTemplateVersionSchema — PATCH /templates/{id}/versions/{v} (admin):
// substitui o schema da draft validando só a ESTRUTURA MÍNIMA (validateDraftStructure);
// o schema completo é validado ao publicar. (Rota
// adicionada ao contrato nesta etapa — sem ela a draft nunca teria schema
// válido para publicar; ver docs/decisoes-pendentes.md.)
func (h *API) UpdateTemplateVersionSchema(ctx context.Context, request genapi.UpdateTemplateVersionSchemaRequestObject) (genapi.UpdateTemplateVersionSchemaResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.UpdateTemplateVersionSchema401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.UpdateTemplateVersionSchema403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.UpdateTemplateVersionSchema400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	schemaJSON, err := json.Marshal(request.Body)
	if err != nil {
		return nil, fmt.Errorf("templates: serializar schema: %w", err)
	}
	var version dbgen.ChecklistTemplateVersion
	err = h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		if _, err := loadDraft(ctx, q, request.Id, request.V); err != nil {
			return err
		}
		// Rascunho: só a estrutura mínima. A validação completa roda ao publicar
		// (PublishTemplateVersion), então rascunho incompleto nunca vira versão vigente.
		if fields := validateDraftStructure(*request.Body); len(fields) > 0 {
			return &ValidationError{Fields: fields}
		}
		v, err := q.UpdateTemplateVersionSchema(ctx, dbgen.UpdateTemplateVersionSchemaParams{
			TemplateID: request.Id,
			Version:    int32(request.V),
			Schema:     schemaJSON,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict // deixou de ser draft entre a leitura e o update
		} else if err != nil {
			return fmt.Errorf("templates: atualizar schema: %w", err)
		}
		if _, err := tx.Exec(ctx, "update checklist_templates set updated_at = now() where id = $1", request.Id); err != nil {
			return fmt.Errorf("templates: atualizar updated_at: %w", err)
		}
		version = v
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_version_update", "template", request.Id,
			map[string]any{"version": request.V}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.UpdateTemplateVersionSchema400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrNotFound):
			return genapi.UpdateTemplateVersionSchema404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.UpdateTemplateVersionSchema409ApplicationProblemPlusJSONResponse(
				problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler update template schema: %w", err)
	}
	return genapi.UpdateTemplateVersionSchema200JSONResponse(mapTemplateVersion(version)), nil
}

// PublishTemplateVersion — POST /templates/{id}/versions/{v}/publish
// (admin): valida o schema completo, supersede a published anterior, publica,
// atualiza current_version e emite template.published — tudo na mesma tx.
func (h *API) PublishTemplateVersion(ctx context.Context, request genapi.PublishTemplateVersionRequestObject) (genapi.PublishTemplateVersionResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.PublishTemplateVersion401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.PublishTemplateVersion403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var version dbgen.ChecklistTemplateVersion
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		draft, err := loadDraft(ctx, q, request.Id, request.V)
		if err != nil {
			return err
		}
		var schema genapi.TemplateSchema
		if err := json.Unmarshal(draft.Schema, &schema); err != nil {
			return fmt.Errorf("templates: schema inválido no banco: %w", err)
		}
		if err := validateTemplateSchema(ctx, q, p.ActiveTenantID, schema, true); err != nil {
			return err
		}
		if err := q.SupersedePublishedVersion(ctx, request.Id); err != nil {
			return fmt.Errorf("templates: supersede: %w", err)
		}
		v, err := q.PublishTemplateVersion(ctx, dbgen.PublishTemplateVersionParams{
			TemplateID:  request.Id,
			Version:     int32(request.V),
			PublishedBy: &p.UserID,
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrConflict
		} else if err != nil {
			return fmt.Errorf("templates: publicar: %w", err)
		}
		if err := q.SetTemplateCurrentVersion(ctx, dbgen.SetTemplateCurrentVersionParams{
			ID:             request.Id,
			CurrentVersion: v.Version,
		}); err != nil {
			return fmt.Errorf("templates: current_version: %w", err)
		}
		if _, err := tx.Exec(ctx, "update checklist_templates set updated_at = now() where id = $1", request.Id); err != nil {
			return fmt.Errorf("templates: atualizar updated_at: %w", err)
		}
		version = v
		if err := events.Emit(ctx, tx, events.Event{
			TenantID:      p.ActiveTenantID,
			Type:          "template.published",
			AggregateType: "template",
			AggregateID:   request.Id,
			Payload:       map[string]any{"template_id": request.Id.String(), "version": int(v.Version)},
			ActorUserID:   &p.UserID,
		}); err != nil {
			return err
		}
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_publish", "template", request.Id,
			map[string]any{"version": int(v.Version)}, remoteIP(ctx))
	})
	if err != nil {
		var vErr *ValidationError
		switch {
		case errors.As(err, &vErr):
			return genapi.PublishTemplateVersion400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(err))}, nil
		case errors.Is(err, ErrNotFound):
			return genapi.PublishTemplateVersion404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		case errors.Is(err, ErrConflict):
			return genapi.PublishTemplateVersion409ApplicationProblemPlusJSONResponse(
				problemOf(ErrConflict)), nil
		}
		return nil, fmt.Errorf("handler publish template: %w", err)
	}
	return genapi.PublishTemplateVersion200JSONResponse(mapTemplateVersion(version)), nil
}

// ArchiveTemplate — POST /templates/{id}/archive (admin): active→archived;
// já archived → 200 idempotente sem nova auditoria (Parte 3.3).
func (h *API) ArchiveTemplate(ctx context.Context, request genapi.ArchiveTemplateRequestObject) (genapi.ArchiveTemplateResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ArchiveTemplate401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.ArchiveTemplate403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	var tmpl dbgen.ChecklistTemplate
	err := h.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		t, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("templates: ler: %w", err)
		}
		if t.Status == "archived" {
			tmpl = t
			return nil // idempotente
		}
		t, err = q.UpdateTemplateStatus(ctx, dbgen.UpdateTemplateStatusParams{ID: t.ID, Status: "archived"})
		if err != nil {
			return fmt.Errorf("templates: arquivar: %w", err)
		}
		if err := tx.QueryRow(ctx, "update checklist_templates set updated_at = now() where id = $1 returning updated_at", t.ID).Scan(&t.UpdatedAt); err != nil {
			return fmt.Errorf("templates: atualizar updated_at: %w", err)
		}
		tmpl = t
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_archive", "template", t.ID, nil, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.ArchiveTemplate404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler archive template: %w", err)
	}
	return genapi.ArchiveTemplate200JSONResponse(mapTemplate(tmpl)), nil
}

// RenameTemplate — PATCH /templates/{id} (admin): troca só o nome do formulário. As versões, os
// links de preenchimento e os checklists já feitos continuam ligados ao mesmo formulário. O nome
// segue a mesma regra da criação (validateTemplateName).
func (h *API) RenameTemplate(ctx context.Context, request genapi.RenameTemplateRequestObject) (genapi.RenameTemplateResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.RenameTemplate401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !isAdmin(p) {
		return genapi.RenameTemplate403ApplicationProblemPlusJSONResponse{
			ForbiddenApplicationProblemPlusJSONResponse: genapi.ForbiddenApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if request.Body == nil {
		return genapi.RenameTemplate400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo ausente")))}, nil
	}
	name, nameErr := validateTemplateName(request.Body.Name)
	if nameErr != "" {
		prob := problemOf(fieldErr("name", nameErr))
		prob.Detail = &nameErr
		return genapi.RenameTemplate400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(prob)}, nil
	}
	var tmpl dbgen.ChecklistTemplate
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		before, err := q.GetTemplate(ctx, request.Id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		} else if err != nil {
			return fmt.Errorf("templates: ler: %w", err)
		}
		t, err := q.RenameTemplate(ctx, dbgen.RenameTemplateParams{ID: before.ID, Name: name})
		if err != nil {
			return fmt.Errorf("templates: renomear: %w", err)
		}
		tmpl = t
		return insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "catalog.template_rename", "template", t.ID,
			map[string]any{"from": before.Name, "to": t.Name}, remoteIP(ctx))
	})
	if err != nil {
		if errors.Is(err, ErrNotFound) {
			return genapi.RenameTemplate404ApplicationProblemPlusJSONResponse{
				NotFoundApplicationProblemPlusJSONResponse: genapi.NotFoundApplicationProblemPlusJSONResponse(
					problemOf(ErrNotFound))}, nil
		}
		return nil, fmt.Errorf("handler rename template: %w", err)
	}
	return genapi.RenameTemplate200JSONResponse(mapTemplate(tmpl)), nil
}

// ListNCCategories — GET /nc-categories: catálogo do tenant, qualquer papel.
func (h *API) ListNCCategories(ctx context.Context, _ genapi.ListNCCategoriesRequestObject) (genapi.ListNCCategoriesResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.ListNCCategories401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	out := genapi.NCCategoryList{Items: []genapi.NCCategory{}}
	err := h.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		rows, err := q.ListNCCategories(ctx, p.ActiveTenantID)
		if err != nil {
			return fmt.Errorf("nc categories: listar: %w", err)
		}
		for _, c := range rows {
			out.Items = append(out.Items, mapNCCategory(c))
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("handler list nc categories: %w", err)
	}
	return genapi.ListNCCategories200JSONResponse(out), nil
}
