package ops

// serviceorders.go — "O.S. de verdade" (SPEC-os-de-verdade): a O.S. é uma linha de
// service_orders, venha de onde vier, com apontamentos, responsável, executor, criticidade,
// cancelamento e histórico. Este arquivo tem os filtros da listagem, o detalhe, a edição, o
// cancelamento, a decisão "Vincular a O.S existente / Criar nova O.S" e os apontamentos.
// Tudo roda em WithRequestTx(scope): o isolamento por empresa vem da RLS.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/events"
)

// friendlyError é um erro de validação cuja mensagem já está em português simples e vai
// direto para a tela (sem o prefixo técnico de ErrValidation).
type friendlyError struct{ msg string }

func (e friendlyError) Error() string        { return e.msg }
func (e friendlyError) Is(target error) bool { return target == ErrValidation }

func friendly(msg string) error { return friendlyError{msg: msg} }

var (
	orderSteps         = []string{"open", "in_progress", "waiting_parts", "waiting_approval", "completed", "cancelled"}
	criticalityValues  = []string{"low", "medium", "high", "urgent"}
	complexityValues   = []string{"low", "medium", "high"}
	originValues       = []string{"internal", "app", "external"}
	appointmentStatus  = []string{"unresolved", "in_resolution", "awaiting_validation", "resolved", "no_action_needed", "archived"}
	appointmentLabelPT = map[string]string{
		"unresolved": "Não resolvido", "in_resolution": "Em progresso", "awaiting_validation": "Aguardando validação",
		"resolved": "Resolvido", "no_action_needed": "Conforme", "archived": "Arquivado",
	}
)

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func validateCriticality(v *string) error {
	if v != nil && !contains(criticalityValues, *v) {
		return friendly("Criticidade inválida. Use Baixa, Média, Alta ou Urgente.")
	}
	return nil
}

func validateComplexity(v *string) error {
	if v != nil && !contains(complexityValues, *v) {
		return friendly("Complexidade inválida. Use Baixo, Médio ou Alto Esforço.")
	}
	return nil
}

// parseID: identificador que não é um uuid nunca existe (404, não erro interno).
func parseID(id string) (string, error) {
	u, err := uuid.Parse(strings.TrimSpace(id))
	if err != nil {
		return "", ErrNotFound
	}
	return u.String(), nil
}

// requireActiveMember confere que o usuário é ativo e da mesma empresa. id vazio = não informado.
func requireActiveMember(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, id, who string) error {
	if id == "" {
		return nil
	}
	parsed, err := uuid.Parse(id)
	if err != nil {
		return friendly(who + " precisa ser um usuário ativo desta empresa.")
	}
	var ok bool
	if err := tx.QueryRow(ctx, `
		select exists (select 1 from users u
		                where u.id = $1::uuid and u.status = 'active'
		                  and exists (select 1 from memberships m where m.user_id = u.id and m.tenant_id = $2::uuid))`,
		parsed.String(), scope.TenantID.String()).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return friendly(who + " precisa ser um usuário ativo desta empresa.")
	}
	return nil
}

// insertHistory registra um fato da O.S. com autor e hora (base de "Tempo em cada etapa").
func insertHistory(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID, appointmentID, kind, from, to, detail string) error {
	var actor *string
	if scope.UserID != uuid.Nil {
		a := scope.UserID.String()
		actor = &a
	}
	_, err := tx.Exec(ctx, `
		insert into service_order_history
		  (tenant_id, service_order_id, appointment_id, kind, from_value, to_value, detail, actor_user_id)
		values ($1::uuid, $2::uuid, nullif($3,'')::uuid, $4, nullif($5,''), nullif($6,''), nullif($7,''), $8::uuid)`,
		scope.TenantID.String(), orderID, appointmentID, kind, from, to, detail, actor)
	return err
}

// emitWorkOrderEvent emite work_order.created / work_order.done (mesmos nomes e formato de
// antes: notificações, ficha do ativo e robôs dependem deles) na transação do fato.
func emitWorkOrderEvent(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, eventType, orderID, vehicleID string, extra map[string]any) error {
	oid, err := uuid.Parse(orderID)
	if err != nil {
		return nil
	}
	payload := map[string]any{"work_order_id": orderID, "vehicle_id": vehicleID}
	if scope.UserID != uuid.Nil {
		payload["by"] = scope.UserID.String()
	}
	for k, v := range extra {
		payload[k] = v
	}
	ev := events.Event{TenantID: scope.TenantID, Type: eventType, AggregateType: "work_order", AggregateID: oid, Payload: payload}
	if scope.UserID != uuid.Nil {
		actor := scope.UserID
		ev.ActorUserID = &actor
	}
	return events.Emit(ctx, tx, ev)
}

// ---------------------------------------------------------------------------------
// Filtros da listagem

// ServiceOrderFilter são os filtros e a ordenação de GET /ops/service-orders.
type ServiceOrderFilter struct {
	Kind          string
	Step          string
	Criticality   string
	Origin        string
	ResponsibleID string
	ExecutorID    string
	UnitID        string
	VehicleID     string
	SOS           *bool
	Overdue       bool
	Q             string // código ou placa
	Sort          string // created_desc (padrão), created_asc, code, criticality
}

// ParseServiceOrderFilter lê os filtros da query string (valores inválidos viram erro de validação
// quando a consulta é montada).
func ParseServiceOrderFilter(q url.Values) ServiceOrderFilter {
	f := ServiceOrderFilter{
		Kind: q.Get("kind"), Step: q.Get("step"), Criticality: q.Get("criticality"), Origin: q.Get("origin"),
		ResponsibleID: q.Get("responsible_id"), ExecutorID: q.Get("executor_id"),
		UnitID: q.Get("unit_id"), VehicleID: q.Get("vehicle_id"),
		Q: strings.TrimSpace(q.Get("q")), Sort: q.Get("sort"),
	}
	switch strings.ToLower(q.Get("sos")) {
	case "true", "1":
		t := true
		f.SOS = &t
	case "false", "0":
		v := false
		f.SOS = &v
	}
	f.Overdue = strings.EqualFold(q.Get("overdue"), "true") || q.Get("overdue") == "1"
	return f
}

func escapeLike(s string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(s)
}

// sql monta o where e o order by (alias o = service_orders, v = vehicles).
func (f ServiceOrderFilter) sql() (string, []any, string, error) {
	var conds []string
	var args []any
	add := func(cond string, v any) {
		args = append(args, v)
		conds = append(conds, strings.ReplaceAll(cond, "$$", fmt.Sprintf("$%d", len(args))))
	}
	if f.Kind != "" {
		if f.Kind != "corrective" && f.Kind != "preventive" {
			return "", nil, "", friendly("Tipo de O.S. inválido.")
		}
		add("o.kind = $$", f.Kind)
	}
	if f.Step != "" {
		if !contains(orderSteps, f.Step) {
			return "", nil, "", friendly("Etapa inválida.")
		}
		add("o.step = $$", f.Step)
	}
	if f.Criticality != "" {
		if !contains(criticalityValues, f.Criticality) {
			return "", nil, "", friendly("Criticidade inválida. Use Baixa, Média, Alta ou Urgente.")
		}
		add("o.criticality = $$", f.Criticality)
	}
	if f.Origin != "" {
		if !contains(originValues, f.Origin) {
			return "", nil, "", friendly("Origem inválida.")
		}
		add("o.origin = $$", f.Origin)
	}
	for _, c := range []struct{ name, val, col string }{
		{"responsável", f.ResponsibleID, "o.responsible_id"}, {"executor", f.ExecutorID, "o.executor_id"},
		{"unidade", f.UnitID, "o.unit_id"}, {"veículo", f.VehicleID, "o.vehicle_id"},
	} {
		if c.val == "" {
			continue
		}
		u, err := uuid.Parse(c.val)
		if err != nil {
			return "", nil, "", friendly("Filtro de " + c.name + " inválido.")
		}
		add(c.col+" = $$::uuid", u.String())
	}
	if f.SOS != nil {
		add("o.sos = $$", *f.SOS)
	}
	if f.Overdue {
		conds = append(conds, "(o.step not in ('completed', 'cancelled') and o.started_at + make_interval(hours => o.sla_hours) < now())")
	}
	if f.Q != "" {
		args = append(args, "%"+escapeLike(f.Q)+"%")
		conds = append(conds, fmt.Sprintf("(o.code ilike $%d or v.plate ilike $%d)", len(args), len(args)))
	}
	where := ""
	if len(conds) > 0 {
		where = " where " + strings.Join(conds, " and ")
	}
	var order string
	switch f.Sort {
	case "", "created_desc":
		order = " order by o.created_at desc, o.id desc"
	case "created_asc":
		order = " order by o.created_at asc, o.id asc"
	case "code":
		order = " order by o.code asc, o.id asc"
	case "criticality":
		order = ` order by (case o.criticality when 'urgent' then 4 when 'high' then 3 when 'medium' then 2 when 'low' then 1 else 0 end) desc, o.created_at desc, o.id desc`
	default:
		return "", nil, "", friendly("Ordenação inválida.")
	}
	return where, args, order, nil
}

// ---------------------------------------------------------------------------------
// Apontamentos

// Appointment é um apontamento da O.S. (a unidade de trabalho).
type Appointment struct {
	ID                string `json:"id"`
	ServiceOrderID    string `json:"service_order_id"`
	Name              string `json:"name"`
	Description       string `json:"description,omitempty"`
	Category          string `json:"category"`
	Status            string `json:"status"`
	Critical          bool   `json:"critical"`
	Complementary     bool   `json:"complementary"`
	Resolution        string `json:"resolution,omitempty"`
	PreviousStatus    string `json:"previous_status,omitempty"`
	ChecklistID       string `json:"checklist_id,omitempty"`
	ChecklistItemCode string `json:"checklist_item_code,omitempty"`
	NCID              string `json:"nc_id,omitempty"`
	OpenedAt          string `json:"opened_at"`
	ResolvedAt        string `json:"resolved_at,omitempty"`
	ArchivedAt        string `json:"archived_at,omitempty"`
	ArchivedBy        string `json:"archived_by,omitempty"`
	CreatedBy         string `json:"created_by,omitempty"`
	CreatedAt         string `json:"created_at"`
	UpdatedAt         string `json:"updated_at"`
}

// AppointmentInput é o pedido para criar um apontamento.
type AppointmentInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Category    string `json:"category"`
	Critical    bool   `json:"critical"`
}

func (a *AppointmentInput) normalize() error {
	a.Name = strings.TrimSpace(a.Name)
	a.Description = strings.TrimSpace(a.Description)
	a.Category = strings.TrimSpace(a.Category)
	if a.Name == "" {
		return friendly("Informe o nome do apontamento.")
	}
	if a.Category == "" {
		return friendly("Informe a categoria do apontamento.")
	}
	return nil
}

const appointmentSelect = `
  select a.id::text, a.service_order_id::text, a.name, coalesce(a.description, ''), a.category, a.status,
         a.critical, a.complementary, coalesce(a.resolution, ''), coalesce(a.previous_status, ''),
         coalesce(a.checklist_id::text, ''), coalesce(a.checklist_item_code, ''), coalesce(a.nc_id::text, ''),
         a.opened_at, a.resolved_at, a.archived_at, coalesce(a.archived_by::text, ''),
         coalesce(a.created_by::text, ''), a.created_at, a.updated_at
  from service_order_appointments a`

func scanAppointment(row pgx.Row) (Appointment, error) {
	var (
		a                              Appointment
		openedAt, createdAt, updatedAt time.Time
		resolvedAt, archivedAt         *time.Time
	)
	if err := row.Scan(&a.ID, &a.ServiceOrderID, &a.Name, &a.Description, &a.Category, &a.Status,
		&a.Critical, &a.Complementary, &a.Resolution, &a.PreviousStatus,
		&a.ChecklistID, &a.ChecklistItemCode, &a.NCID,
		&openedAt, &resolvedAt, &archivedAt, &a.ArchivedBy, &a.CreatedBy, &createdAt, &updatedAt); err != nil {
		return Appointment{}, err
	}
	a.OpenedAt = openedAt.UTC().Format(time.RFC3339)
	a.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	a.UpdatedAt = updatedAt.UTC().Format(time.RFC3339)
	if resolvedAt != nil {
		a.ResolvedAt = resolvedAt.UTC().Format(time.RFC3339)
	}
	if archivedAt != nil {
		a.ArchivedAt = archivedAt.UTC().Format(time.RFC3339)
	}
	return a, nil
}

func insertAppointment(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, orderID string, a AppointmentInput, complementary bool) error {
	_, err := tx.Exec(ctx, `
		insert into service_order_appointments
		  (tenant_id, service_order_id, name, description, category, critical, complementary, created_by)
		values ($1::uuid, $2::uuid, $3, nullif($4,''), $5, $6, $7, (select x.id from users x where x.id = $8::uuid))`,
		scope.TenantID.String(), orderID, a.Name, a.Description, a.Category, a.Critical, complementary, scope.UserID.String())
	return mapWriteError(err)
}

// stepClosedMessage: O.S. encerrada não aceita mudança nos apontamentos.
func stepClosedMessage(step string) string {
	if step == "cancelled" {
		return "Esta O.S. foi cancelada e os apontamentos não podem mais ser alterados."
	}
	return "Esta O.S. já foi concluída e os apontamentos não podem mais ser alterados."
}

// AddServiceOrderAppointment — POST /ops/service-orders/{id}/appointments. Em O.S. já em
// andamento (qualquer etapa depois de "aberta") o apontamento nasce complementar.
func (s *Service) AddServiceOrderAppointment(ctx context.Context, scope kxdb.Scope, orderID string, in AppointmentInput) (Appointment, error) {
	id, err := parseID(orderID)
	if err != nil {
		return Appointment{}, err
	}
	if err := in.normalize(); err != nil {
		return Appointment{}, err
	}
	var out Appointment
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var step string
		if err := tx.QueryRow(ctx, `select step from service_orders where id = $1::uuid for update`, id).Scan(&step); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if step == "completed" || step == "cancelled" {
			return friendly(stepClosedMessage(step))
		}
		validCategory, err := ValidateCategoryTx(ctx, tx, in.Category)
		if err != nil {
			return err
		}
		in.Category = validCategory
		var apID string
		if err := tx.QueryRow(ctx, `
			insert into service_order_appointments
			  (tenant_id, service_order_id, name, description, category, critical, complementary, created_by)
			values ($1::uuid, $2::uuid, $3, nullif($4,''), $5, $6, $7, (select x.id from users x where x.id = $8::uuid))
			returning id::text`,
			scope.TenantID.String(), id, in.Name, in.Description, in.Category, in.Critical, step != "open",
			scope.UserID.String()).Scan(&apID); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, scope, id, apID, "appointment_added", "", "unresolved", in.Name); err != nil {
			return err
		}
		out, err = scanAppointment(tx.QueryRow(ctx, appointmentSelect+` where a.id = $1::uuid`, apID))
		return err
	})
	return out, err
}

// UpdateAppointment — PATCH /ops/service-order-appointments/{id}. Campos aceitos: status,
// resolution, name, description, category, critical. Arquivado só volta para a situação
// anterior (Desarquivar); em O.S. concluída ou cancelada o apontamento não muda.
func (s *Service) UpdateAppointment(ctx context.Context, scope kxdb.Scope, appointmentID string, patch map[string]json.RawMessage) (Appointment, error) {
	id, err := parseID(appointmentID)
	if err != nil {
		return Appointment{}, err
	}
	for k := range patch {
		switch k {
		case "status", "resolution", "name", "description", "category", "critical":
		default:
			return Appointment{}, friendly("Campo não reconhecido: " + k + ".")
		}
	}
	if len(patch) == 0 {
		return Appointment{}, friendly("Informe ao menos um campo para alterar.")
	}
	var out Appointment
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var (
			orderID, cur, prev, step string
			name                     string
		)
		if err := tx.QueryRow(ctx, `
			select a.service_order_id::text, a.status, coalesce(a.previous_status, ''), a.name, o.step
			  from service_order_appointments a join service_orders o on o.id = a.service_order_id
			 where a.id = $1::uuid for update of a`, id).Scan(&orderID, &cur, &prev, &name, &step); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if step == "completed" || step == "cancelled" {
			return friendly(stepClosedMessage(step))
		}

		var sets []string
		var args []any
		set := func(col string, v any) {
			args = append(args, v)
			sets = append(sets, fmt.Sprintf("%s = $%d", col, len(args)+1)) // $1 é o id
		}
		var edited []string

		newStatus := cur
		if raw, ok := patch["status"]; ok {
			var v string
			if err := json.Unmarshal(raw, &v); err != nil || !contains(appointmentStatus, v) {
				return friendly("Situação do apontamento inválida.")
			}
			newStatus = v
		}
		otherEdit := false
		for k := range patch {
			if k != "status" {
				otherEdit = true
			}
		}
		if cur == "archived" {
			if otherEdit {
				return friendly("Desarquive o apontamento antes de alterá-lo.")
			}
			back := prev
			if back == "" {
				back = "unresolved"
			}
			if newStatus != "archived" && newStatus != back {
				return friendly("Para desarquivar, volte o apontamento para a situação anterior (" + appointmentLabelPT[back] + ").")
			}
		}
		if raw, ok := patch["name"]; ok {
			var v string
			if err := json.Unmarshal(raw, &v); err != nil || strings.TrimSpace(v) == "" {
				return friendly("Informe o nome do apontamento.")
			}
			set("name", strings.TrimSpace(v))
			edited = append(edited, "nome")
		}
		if raw, ok := patch["category"]; ok {
			var v string
			if err := json.Unmarshal(raw, &v); err != nil || strings.TrimSpace(v) == "" {
				return friendly("Informe a categoria do apontamento.")
			}
			valid, err := ValidateCategoryTx(ctx, tx, v)
			if err != nil {
				return err
			}
			set("category", valid)
			edited = append(edited, "categoria")
		}
		for _, f := range []struct{ key, col, label string }{
			{"description", "description", "descrição"}, {"resolution", "resolution", "resolução"},
		} {
			raw, ok := patch[f.key]
			if !ok {
				continue
			}
			var v *string
			if err := json.Unmarshal(raw, &v); err != nil {
				return friendly("Valor inválido em " + f.label + ".")
			}
			if v != nil && strings.TrimSpace(*v) == "" {
				v = nil
			}
			if v != nil {
				t := strings.TrimSpace(*v)
				v = &t
			}
			set(f.col, v)
			edited = append(edited, f.label)
		}
		if raw, ok := patch["critical"]; ok {
			var v bool
			if err := json.Unmarshal(raw, &v); err != nil {
				return friendly("Valor inválido em apontamento crítico.")
			}
			set("critical", v)
			edited = append(edited, "crítico")
		}

		if newStatus != cur {
			set("status", newStatus)
			wasDone := cur == "resolved" || cur == "no_action_needed"
			isDone := newStatus == "resolved" || newStatus == "no_action_needed"
			switch {
			case isDone && !wasDone:
				sets = append(sets, "resolved_at = now()")
			case !isDone && wasDone:
				sets = append(sets, "resolved_at = null")
			}
			switch {
			case newStatus == "archived":
				set("previous_status", cur)
				sets = append(sets, "archived_at = now()")
				set("archived_by", nilIfBlankUser(ctx, tx, scope))
			case cur == "archived":
				sets = append(sets, "previous_status = null", "archived_at = null", "archived_by = null")
			}
		}
		if len(sets) == 0 {
			return friendly("Nada mudou neste apontamento.")
		}
		sets = append(sets, "updated_at = now()")
		if _, err := tx.Exec(ctx, `update service_order_appointments set `+strings.Join(sets, ", ")+` where id = $1::uuid`,
			append([]any{id}, args...)...); err != nil {
			return mapWriteError(err)
		}
		if newStatus != cur {
			if err := insertHistory(ctx, tx, scope, orderID, id, "appointment_status", cur, newStatus, name); err != nil {
				return err
			}
		}
		if len(edited) > 0 {
			if err := insertHistory(ctx, tx, scope, orderID, id, "appointment_updated", "", "", name+": "+strings.Join(edited, ", ")); err != nil {
				return err
			}
		}
		var err error
		out, err = scanAppointment(tx.QueryRow(ctx, appointmentSelect+` where a.id = $1::uuid`, id))
		return err
	})
	return out, err
}

// nilIfBlankUser devolve o id do usuário da requisição se ele existe em users (a FK de autoria
// só aceita usuário real), senão nulo.
func nilIfBlankUser(ctx context.Context, tx pgx.Tx, scope kxdb.Scope) *string {
	if scope.UserID == uuid.Nil {
		return nil
	}
	var id string
	if err := tx.QueryRow(ctx, `select id::text from users where id = $1::uuid`, scope.UserID.String()).Scan(&id); err != nil {
		return nil
	}
	return &id
}

// ---------------------------------------------------------------------------------
// Detalhe

// ServiceOrderChecklist é o checklist que gerou a O.S.
type ServiceOrderChecklist struct {
	ID           string `json:"id"`
	TemplateName string `json:"template_name"`
	CompletedAt  string `json:"completed_at"`
}

// ServiceOrderHistoryEntry é um fato do histórico da O.S.
type ServiceOrderHistoryEntry struct {
	ID            string `json:"id"`
	Kind          string `json:"kind"`
	From          string `json:"from,omitempty"`
	To            string `json:"to,omitempty"`
	Detail        string `json:"detail,omitempty"`
	AppointmentID string `json:"appointment_id,omitempty"`
	ActorID       string `json:"actor_id,omitempty"`
	ActorName     string `json:"actor_name,omitempty"`
	CreatedAt     string `json:"created_at"`
}

// ServiceOrderDetail é a resposta de GET /ops/service-orders/{id}.
type ServiceOrderDetail struct {
	Order        ServiceOrderItem           `json:"order"`
	Appointments []Appointment              `json:"appointments"`
	Checklist    *ServiceOrderChecklist     `json:"checklist"`
	Children     []ServiceOrderItem         `json:"children"`
	OpenOrder    *ServiceOrderItem          `json:"open_order"`
	History      []ServiceOrderHistoryEntry `json:"history"`
}

// GetServiceOrderDetail — GET /ops/service-orders/{id}. open_order é a O.S. aberta do mesmo
// ativo, só quando a pergunta "vincular ou criar nova" está pendente e a O.S. ainda está aberta.
func (s *Service) GetServiceOrderDetail(ctx context.Context, scope kxdb.Scope, orderID string) (ServiceOrderDetail, error) {
	id, err := parseID(orderID)
	if err != nil {
		return ServiceOrderDetail{}, err
	}
	out := ServiceOrderDetail{Appointments: []Appointment{}, Children: []ServiceOrderItem{}, History: []ServiceOrderHistoryEntry{}}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		order, err := scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		order.ChatMessages = []ServiceOrderChatMessage{}
		chatRows, err := tx.Query(ctx, `select id::text, sender, role, text, created_at
		                                  from service_order_chat where service_order_id = $1::uuid order by created_at`, id)
		if err != nil {
			return err
		}
		for chatRows.Next() {
			var m ServiceOrderChatMessage
			var at time.Time
			if err := chatRows.Scan(&m.ID, &m.Sender, &m.Role, &m.Text, &at); err != nil {
				chatRows.Close()
				return err
			}
			m.CreatedAt = at.UTC().Format(time.RFC3339)
			order.ChatMessages = append(order.ChatMessages, m)
		}
		chatRows.Close()
		if err := chatRows.Err(); err != nil {
			return err
		}
		out.Order = order

		apRows, err := tx.Query(ctx, appointmentSelect+` where a.service_order_id = $1::uuid order by a.created_at, a.id`, id)
		if err != nil {
			return err
		}
		for apRows.Next() {
			a, err := scanAppointment(apRows)
			if err != nil {
				apRows.Close()
				return err
			}
			out.Appointments = append(out.Appointments, a)
		}
		apRows.Close()
		if err := apRows.Err(); err != nil {
			return err
		}

		if order.ChecklistID != "" {
			var cl ServiceOrderChecklist
			var at time.Time
			err := tx.QueryRow(ctx, `
				select c.id::text, t.name, c.completed_at
				  from checklists c
				  join checklist_template_versions v on v.id = c.template_version_id
				  join checklist_templates t on t.id = v.template_id
				 where c.id = $1::uuid limit 1`, order.ChecklistID).Scan(&cl.ID, &cl.TemplateName, &at)
			if err == nil {
				cl.CompletedAt = at.UTC().Format(time.RFC3339)
				out.Checklist = &cl
			} else if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}

		childRows, err := tx.Query(ctx, serviceOrderSelect+` where o.parent_id = $1::uuid order by o.created_at, o.id`, id)
		if err != nil {
			return err
		}
		for childRows.Next() {
			c, err := scanServiceOrder(childRows)
			if err != nil {
				childRows.Close()
				return err
			}
			out.Children = append(out.Children, c)
		}
		childRows.Close()
		if err := childRows.Err(); err != nil {
			return err
		}

		if order.PendingLinkTo != "" && order.Step != "completed" && order.Step != "cancelled" {
			target, err := scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, order.PendingLinkTo))
			if err == nil && target.Step != "completed" && target.Step != "cancelled" {
				out.OpenOrder = &target
			} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
		}

		histRows, err := tx.Query(ctx, `
			select h.id::text, h.kind, coalesce(h.from_value, ''), coalesce(h.to_value, ''), coalesce(h.detail, ''),
			       coalesce(h.appointment_id::text, ''), coalesce(h.actor_user_id::text, ''), coalesce(u.name, ''), h.created_at
			  from service_order_history h left join users u on u.id = h.actor_user_id
			 where h.service_order_id = $1::uuid order by h.created_at, h.id`, id)
		if err != nil {
			return err
		}
		defer histRows.Close()
		for histRows.Next() {
			var e ServiceOrderHistoryEntry
			var at time.Time
			if err := histRows.Scan(&e.ID, &e.Kind, &e.From, &e.To, &e.Detail, &e.AppointmentID, &e.ActorID, &e.ActorName, &at); err != nil {
				return err
			}
			e.CreatedAt = at.UTC().Format(time.RFC3339)
			out.History = append(out.History, e)
		}
		return histRows.Err()
	})
	if err != nil {
		return ServiceOrderDetail{}, err
	}
	return out, nil
}

// ---------------------------------------------------------------------------------
// Edição, cancelamento e decisão de vínculo

var orderFieldLabel = map[string]string{
	"criticality": "criticidade", "complexity": "complexidade", "responsible_id": "responsável",
	"executor_id": "executor", "sos": "SOS", "title": "título", "note": "observação", "sla_hours": "prazo (horas)",
}

// UpdateServiceOrder — PATCH /ops/service-orders/{id}: criticality, complexity, responsible_id,
// executor_id, sos, title, note, sla_hours. null limpa criticidade, complexidade, responsável,
// executor e observação. Responsável e executor têm de ser usuários ativos da mesma empresa.
func (s *Service) UpdateServiceOrder(ctx context.Context, scope kxdb.Scope, orderID string, patch map[string]json.RawMessage) (ServiceOrderItem, error) {
	id, err := parseID(orderID)
	if err != nil {
		return ServiceOrderItem{}, err
	}
	for k := range patch {
		if _, ok := orderFieldLabel[k]; !ok {
			return ServiceOrderItem{}, friendly("Campo não reconhecido: " + k + ".")
		}
	}
	if len(patch) == 0 {
		return ServiceOrderItem{}, friendly("Informe ao menos um campo para alterar.")
	}
	var out ServiceOrderItem
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var step string
		if err := tx.QueryRow(ctx, `select step from service_orders where id = $1::uuid for update`, id).Scan(&step); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if step == "cancelled" {
			return friendly("Esta O.S. foi cancelada e não pode mais ser alterada.")
		}
		var sets []string
		var args []any
		set := func(col string, v any, cast ...string) {
			args = append(args, v)
			c := ""
			if len(cast) > 0 {
				c = cast[0]
			}
			sets = append(sets, fmt.Sprintf("%s = $%d%s", col, len(args)+1, c))
		}
		var changed []string
		for _, key := range []string{"criticality", "complexity", "responsible_id", "executor_id", "sos", "title", "note", "sla_hours"} {
			raw, ok := patch[key]
			if !ok {
				continue
			}
			changed = append(changed, orderFieldLabel[key])
			switch key {
			case "criticality", "complexity":
				var v *string
				if err := json.Unmarshal(raw, &v); err != nil {
					return friendly("Valor inválido em " + orderFieldLabel[key] + ".")
				}
				if key == "criticality" {
					err = validateCriticality(v)
				} else {
					err = validateComplexity(v)
				}
				if err != nil {
					return err
				}
				set(key, v)
			case "responsible_id", "executor_id":
				var v *string
				if err := json.Unmarshal(raw, &v); err != nil {
					return friendly("Valor inválido em " + orderFieldLabel[key] + ".")
				}
				who := "O responsável"
				if key == "executor_id" {
					who = "O executor"
				}
				if v != nil && strings.TrimSpace(*v) != "" {
					if err := requireActiveMember(ctx, tx, scope, strings.TrimSpace(*v), who); err != nil {
						return err
					}
					t := strings.TrimSpace(*v)
					set(key, &t, "::uuid")
				} else {
					set(key, nil, "::uuid")
				}
			case "sos":
				var v bool
				if err := json.Unmarshal(raw, &v); err != nil {
					return friendly("Valor inválido em SOS.")
				}
				set("sos", v)
			case "title":
				var v string
				if err := json.Unmarshal(raw, &v); err != nil || strings.TrimSpace(v) == "" {
					return friendly("Informe o título da O.S.")
				}
				set("title", strings.TrimSpace(v))
			case "note":
				var v *string
				if err := json.Unmarshal(raw, &v); err != nil {
					return friendly("Valor inválido em observação.")
				}
				if v != nil && strings.TrimSpace(*v) == "" {
					v = nil
				}
				set("note", v)
			case "sla_hours":
				var v int
				if err := json.Unmarshal(raw, &v); err != nil || v <= 0 || v > 24*365 {
					return friendly("Informe o prazo em horas, com um número maior que zero.")
				}
				set("sla_hours", v)
			}
		}
		sets = append(sets, "updated_at = now()")
		if _, err := tx.Exec(ctx, `update service_orders set `+strings.Join(sets, ", ")+` where id = $1::uuid`,
			append([]any{id}, args...)...); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, scope, id, "", "updated", "", "", strings.Join(changed, ", ")); err != nil {
			return err
		}
		out, err = scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		return err
	})
	return out, err
}

// CancelServiceOrder — POST /ops/service-orders/{id}/cancel. Exige o motivo ("Motivo do
// cancelamento"); grava autor e hora. O.S. concluída ou já cancelada não pode ser cancelada.
func (s *Service) CancelServiceOrder(ctx context.Context, scope kxdb.Scope, orderID, reason string) (ServiceOrderItem, error) {
	id, err := parseID(orderID)
	if err != nil {
		return ServiceOrderItem{}, err
	}
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return ServiceOrderItem{}, friendly("Informe o motivo do cancelamento.")
	}
	var out ServiceOrderItem
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var step string
		if err := tx.QueryRow(ctx, `select step from service_orders where id = $1::uuid for update`, id).Scan(&step); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		switch step {
		case "cancelled":
			return friendly("Esta O.S. já está cancelada.")
		case "completed":
			return friendly("Esta O.S. já foi concluída e não pode ser cancelada.")
		}
		if _, err := tx.Exec(ctx, `
			update service_orders
			   set step = 'cancelled', cancelled_at = now(), cancel_reason = $2, pending_link_to = null,
			       cancelled_by = (select x.id from users x where x.id = $3::uuid), updated_at = now()
			 where id = $1::uuid`, id, reason, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, scope, id, "", "cancelled", step, "cancelled", reason); err != nil {
			return err
		}
		var err error
		out, err = scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		return err
	})
	return out, err
}

// DecideServiceOrderLink — POST /ops/service-orders/{id}/link-decision {action: link|keep}.
//
//	keep: "Criar nova O.S" — limpa pending_link_to.
//	link: "Vincular a O.S existente" — os apontamentos passam para a O.S. de destino (marcados
//	      complementares se ela já estava em andamento) e esta O.S. fica cancelada, com
//	      merged_into_id e o motivo "Apontamentos vinculados à O.S. <código>".
//
// Devolve a O.S. consultada (a nova, já resolvida).
func (s *Service) DecideServiceOrderLink(ctx context.Context, scope kxdb.Scope, orderID, action string) (ServiceOrderItem, error) {
	id, err := parseID(orderID)
	if err != nil {
		return ServiceOrderItem{}, err
	}
	if action != "link" && action != "keep" {
		return ServiceOrderItem{}, friendly("Escolha Vincular a O.S existente ou Criar nova O.S.")
	}
	var out ServiceOrderItem
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var step, code, pending string
		if err := tx.QueryRow(ctx, `select step, code, coalesce(pending_link_to::text, '')
		                              from service_orders where id = $1::uuid for update`, id).Scan(&step, &code, &pending); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if step == "completed" || step == "cancelled" {
			return friendly("Esta O.S. já foi encerrada.")
		}
		if pending == "" {
			return friendly("Esta O.S. não tem pergunta pendente sobre vínculo.")
		}
		if action == "keep" {
			if _, err := tx.Exec(ctx, `update service_orders set pending_link_to = null, updated_at = now() where id = $1::uuid`, id); err != nil {
				return err
			}
			if err := insertHistory(ctx, tx, scope, id, "", "link_kept", "", "", "Mantida como nova O.S."); err != nil {
				return err
			}
		} else {
			var targetStep, targetCode string
			if err := tx.QueryRow(ctx, `select step, code from service_orders where id = $1::uuid for update`, pending).
				Scan(&targetStep, &targetCode); err != nil {
				if errors.Is(err, pgx.ErrNoRows) {
					return friendly("A O.S. aberta deste veículo não existe mais. Escolha Criar nova O.S.")
				}
				return err
			}
			if targetStep == "completed" || targetStep == "cancelled" {
				return friendly("A O.S. aberta deste veículo já foi encerrada. Escolha Criar nova O.S.")
			}
			tag, err := tx.Exec(ctx, `
				update service_order_appointments
				   set service_order_id = $2::uuid, complementary = complementary or $3, updated_at = now()
				 where service_order_id = $1::uuid`, id, pending, targetStep != "open")
			if err != nil {
				return err
			}
			reason := "Apontamentos vinculados à O.S. " + targetCode
			if _, err := tx.Exec(ctx, `
				update service_orders
				   set step = 'cancelled', cancelled_at = now(), cancel_reason = $2, merged_into_id = $3::uuid,
				       pending_link_to = null, cancelled_by = (select x.id from users x where x.id = $4::uuid), updated_at = now()
				 where id = $1::uuid`, id, reason, pending, scope.UserID.String()); err != nil {
				return mapWriteError(err)
			}
			if err := insertHistory(ctx, tx, scope, id, "", "linked", step, "cancelled", reason); err != nil {
				return err
			}
			if err := insertHistory(ctx, tx, scope, pending, "", "linked", "", "",
				fmt.Sprintf("Recebeu %d apontamento(s) da O.S. %s", tag.RowsAffected(), code)); err != nil {
				return err
			}
		}
		out, err = scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		return err
	})
	return out, err
}
