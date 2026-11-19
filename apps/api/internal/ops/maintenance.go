package ops

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	kxdb "kxfleet/api/internal/platform/db"
)

// maintenance.go — núcleo relacional dos Módulos Serviços/OS e Peças (migration
// 0015). Substitui o estado em memória por leitura/escrita direta nas tabelas,
// escopadas por RLS via WithRequestTx(scope). IDs trafegam como texto (::text na
// leitura, nullif($n,'')::uuid na escrita) para casar os ids string do front e
// evitar o codec de uuid do pgx; numéricos são lidos com ::float8.

const serviceOrderSelect = `
  select o.id::text, o.code, coalesce(o.parent_id::text, ''), o.vehicle_id::text,
         coalesce(v.plate, ''), coalesce(o.unit_id::text, ''), coalesce(u.name, ''),
         o.kind, o.category, o.step, o.title, coalesce(o.workshop_id::text, ''),
         coalesce(sc.name, ''), o.odometer_km, o.estimated_cost::float8, o.actual_cost::float8,
         o.sla_hours, o.started_at, o.completed_at, coalesce(o.checklist_id::text, ''),
         coalesce(o.nc_id::text, ''),
         (select count(*) from service_orders c where c.parent_id = o.id)::int,
         o.criticality, o.complexity, o.origin,
         coalesce(o.responsible_id::text, ''), coalesce(ru.name, ''),
         coalesce(o.executor_id::text, ''), coalesce(eu.name, ''),
         o.sos, coalesce(o.note, ''), coalesce(o.created_by::text, ''), o.created_at,
         o.cancelled_at, coalesce(o.cancelled_by::text, ''), coalesce(o.cancel_reason, ''),
         coalesce(o.pending_link_to::text, ''), coalesce(o.merged_into_id::text, ''),
         coalesce(ap.categories, '{}'::text[]),
         ap.unresolved, ap.in_resolution, ap.awaiting_validation, ap.resolved, ap.no_action_needed, ap.archived,
         coalesce((select max(h.created_at) from service_order_history h
                    where h.service_order_id = o.id and h.kind in ('created', 'step_changed', 'cancelled')), o.started_at)
  from service_orders o
  left join vehicles v on v.id = o.vehicle_id
  left join units u on u.id = o.unit_id
  left join service_centers sc on sc.id = o.workshop_id
  left join users ru on ru.id = o.responsible_id
  left join users eu on eu.id = o.executor_id
  left join lateral (
    select count(*) filter (where a.status = 'unresolved')::int as unresolved,
           count(*) filter (where a.status = 'in_resolution')::int as in_resolution,
           count(*) filter (where a.status = 'awaiting_validation')::int as awaiting_validation,
           count(*) filter (where a.status = 'resolved')::int as resolved,
           count(*) filter (where a.status = 'no_action_needed')::int as no_action_needed,
           count(*) filter (where a.status = 'archived')::int as archived,
           (select array_agg(g.category order by g.first_at, g.category)
              from (select x.category, min(x.created_at) as first_at
                      from service_order_appointments x where x.service_order_id = o.id
                     group by x.category) g) as categories
      from service_order_appointments a where a.service_order_id = o.id) ap on true`

func scanServiceOrder(row pgx.Row) (ServiceOrderItem, error) {
	var (
		it                                  ServiceOrderItem
		startedAt, createdAt                time.Time
		completedAt, cancelledAt            *time.Time
		unresolved, inRes, awaiting, resolv int
		noAction, archived                  int
		enteredAt                           time.Time
	)
	if err := row.Scan(
		&it.ID, &it.Code, &it.ParentID, &it.VehicleID, &it.VehiclePlate, &it.UnitID, &it.UnitName,
		&it.Kind, &it.Category, &it.Step, &it.Title, &it.WorkshopID, &it.WorkshopName,
		&it.OdometerKM, &it.EstimatedCost, &it.ActualCost, &it.SLAHours,
		&startedAt, &completedAt, &it.ChecklistID, &it.NCID, &it.ChildrenCount,
		&it.Criticality, &it.Complexity, &it.Origin,
		&it.ResponsibleID, &it.ResponsibleName, &it.ExecutorID, &it.ExecutorName,
		&it.SOS, &it.Note, &it.CreatedBy, &createdAt,
		&cancelledAt, &it.CancelledBy, &it.CancelReason, &it.PendingLinkTo, &it.MergedIntoID,
		&it.Categories,
		&unresolved, &inRes, &awaiting, &resolv, &noAction, &archived, &enteredAt,
	); err != nil {
		return ServiceOrderItem{}, err
	}
	it.StartedAt = startedAt.UTC().Format(time.RFC3339)
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	it.enteredStageAt = enteredAt.UTC().Format(time.RFC3339)
	if completedAt != nil {
		it.CompletedAt = completedAt.UTC().Format(time.RFC3339)
	}
	if cancelledAt != nil {
		it.CancelledAt = cancelledAt.UTC().Format(time.RFC3339)
	}
	it.AppointmentCounts = map[string]int{
		"unresolved": unresolved, "in_resolution": inRes, "awaiting_validation": awaiting,
		"resolved": resolv, "no_action_needed": noAction, "archived": archived,
	}
	it.AppointmentsOpen = unresolved + inRes + awaiting
	it.AppointmentsTotal = unresolved + inRes + awaiting + resolv + noAction
	if len(it.Categories) == 0 {
		it.Categories = []string{it.Category}
	}
	it.ChatMessages = []ServiceOrderChatMessage{}
	return it, nil
}

func loadChatByOrder(ctx context.Context, tx pgx.Tx) (map[string][]ServiceOrderChatMessage, error) {
	rows, err := tx.Query(ctx, `select service_order_id::text, id::text, sender, role, text, created_at
	                            from service_order_chat order by created_at`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	byOrder := make(map[string][]ServiceOrderChatMessage)
	for rows.Next() {
		var orderID string
		var msg ServiceOrderChatMessage
		var createdAt time.Time
		if err := rows.Scan(&orderID, &msg.ID, &msg.Sender, &msg.Role, &msg.Text, &createdAt); err != nil {
			return nil, err
		}
		msg.CreatedAt = createdAt.UTC().Format(time.RFC3339)
		byOrder[orderID] = append(byOrder[orderID], msg)
	}
	return byOrder, rows.Err()
}

const serviceCenterSelect = `
  select sc.id::text, sc.name, sc.cnpj, sc.city, sc.state, sc.lat, sc.lng,
         sc.distance_km::float8,
         coalesce((select round(avg(f.stars)::numeric, 1) from service_center_feedback f where f.service_center_id = sc.id), 0)::float8, sc.segments, sc.capacity_boxes,
         sc.phone, sc.homologated,
         (select count(*) from service_orders o where o.workshop_id = sc.id and o.step not in ('completed', 'cancelled'))::int
  from service_centers sc`

func scanServiceCenter(row pgx.Row) (ServiceCenter, error) {
	var c ServiceCenter
	if err := row.Scan(&c.ID, &c.Name, &c.CNPJ, &c.City, &c.State, &c.Lat, &c.Lng,
		&c.DistanceKM, &c.Rating, &c.Segments, &c.CapacityBoxes, &c.Phone, &c.Homologated,
		&c.ActiveOrders); err != nil {
		return ServiceCenter{}, err
	}
	if c.Segments == nil {
		c.Segments = []string{}
	}
	return c, nil
}

// ListMaintenance devolve as OS (com chat e contagem de filhas) e as oficinas do
// tenant (com ocupação de boxes calculada pelas OS abertas).
func (s *Service) ListMaintenance(ctx context.Context, scope kxdb.Scope) ([]ServiceOrderItem, []ServiceCenter, error) {
	return s.ListServiceOrders(ctx, scope, ServiceOrderFilter{})
}

// ListServiceOrders é a listagem de O.S. com filtros e ordenação (GET /ops/service-orders).
func (s *Service) ListServiceOrders(ctx context.Context, scope kxdb.Scope, f ServiceOrderFilter) ([]ServiceOrderItem, []ServiceCenter, error) {
	where, args, order, err := f.sql()
	if err != nil {
		return nil, nil, err
	}
	orders := []ServiceOrderItem{}
	centers := []ServiceCenter{}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, serviceOrderSelect+where+order, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			it, err := scanServiceOrder(rows)
			if err != nil {
				return err
			}
			orders = append(orders, it)
		}
		if err := rows.Err(); err != nil {
			return err
		}

		chat, err := loadChatByOrder(ctx, tx)
		if err != nil {
			return err
		}
		for i := range orders {
			if msgs := chat[orders[i].ID]; msgs != nil {
				orders[i].ChatMessages = msgs
			}
		}

		centerRows, err := tx.Query(ctx, serviceCenterSelect+` order by sc.name`)
		if err != nil {
			return err
		}
		defer centerRows.Close()
		for centerRows.Next() {
			c, err := scanServiceCenter(centerRows)
			if err != nil {
				return err
			}
			centers = append(centers, c)
		}
		return centerRows.Err()
	})
	return orders, centers, err
}

const msgMinCenterBoxes = "Informe ao menos 1 box de atendimento."

// validateServiceCenterForWrite valida a oficina para gravar. CapacityBoxes 0 quer dizer "não
// informado": na criação vale 1 box e na edição fica o número atual. O 0 digitado na tela chega
// pelo handler, que vê o campo no corpo e recusa (boxesBelowOne): o struct não distingue os dois.
func validateServiceCenterForWrite(in ServiceCenter) (ServiceCenter, error) {
	if in.CapacityBoxes < 0 {
		return ServiceCenter{}, friendly(msgMinCenterBoxes)
	}
	return validateServiceCenterInput(in)
}

// decodeServiceCenterBody decodifica o corpo da oficina e recusa capacity_boxes informado abaixo
// de 1, com a mesma mensagem da tela.
func decodeServiceCenterBody(w http.ResponseWriter, r *http.Request, target any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 2<<20)
	raw, err := io.ReadAll(r.Body)
	if err != nil {
		writeError(w, http.StatusBadRequest, "ops: JSON inválido")
		return false
	}
	r.Body = io.NopCloser(bytes.NewReader(raw))
	if !decodeJSON(w, r, target) {
		return false
	}
	if boxesBelowOne(raw) {
		writeServiceError(w, friendly(msgMinCenterBoxes))
		return false
	}
	return true
}

// boxesBelowOne: o corpo trouxe capacity_boxes com número menor que 1.
func boxesBelowOne(raw []byte) bool {
	var probe struct {
		CapacityBoxes *float64 `json:"capacity_boxes"`
	}
	if json.Unmarshal(raw, &probe) != nil || probe.CapacityBoxes == nil {
		return false
	}
	return *probe.CapacityBoxes < 1
}

// CreateServiceCenter cadastra uma nova oficina credenciada para o tenant e
// devolve a linha completa com active_orders = 0.
func (s *Service) CreateServiceCenter(ctx context.Context, scope kxdb.Scope, in ServiceCenter) (ServiceCenter, error) {
	clean, err := validateServiceCenterForWrite(in)
	if err != nil {
		return ServiceCenter{}, err
	}
	if clean.CapacityBoxes == 0 {
		clean.CapacityBoxes = 1
	}
	var out ServiceCenter
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into service_centers
		    (tenant_id, name, cnpj, city, state, lat, lng, distance_km, segments, capacity_boxes, phone, homologated)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
		  returning id::text`,
			scope.TenantID.String(), clean.Name, clean.CNPJ, clean.City, clean.State, clean.Lat, clean.Lng,
			clean.DistanceKM, clean.Segments, clean.CapacityBoxes, clean.Phone, clean.Homologated,
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanServiceCenter(tx.QueryRow(ctx, serviceCenterSelect+` where sc.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return ServiceCenter{}, err
	}
	return out, nil
}

// ServiceCenterUpdateInput reúne os campos cadastrais e os contatos opcionais de edição da oficina.
type ServiceCenterUpdateInput struct {
	ServiceCenter
	ContactEmails *[]string `json:"contact_emails,omitempty"`
	WhatsApp      *string   `json:"whatsapp,omitempty"`
}

const (
	serviceCenterHasOrdersMsg  = "Esta oficina já tem Ordem de Serviço (O.S.) vinculada e não pode ser excluída."
	serviceCenterHasHistoryMsg = "Esta oficina já possui histórico de orçamento, link ou avaliação e não pode ser excluída."
)

// ApproveServiceCenter marca a oficina como aprovada (homologated = true) no tenant atual.
func (s *Service) ApproveServiceCenter(ctx context.Context, scope kxdb.Scope, id string) (ServiceCenter, error) {
	cid, err := parseID(id)
	if err != nil {
		return ServiceCenter{}, err
	}
	var out ServiceCenter
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var updatedID string
		err := tx.QueryRow(ctx, `
		  update service_centers
		     set homologated = true,
		         updated_at = now()
		   where id = $1::uuid
		   returning id::text`, cid).Scan(&updatedID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanServiceCenter(tx.QueryRow(ctx, serviceCenterSelect+` where sc.id = $1::uuid`, updatedID))
		return err
	})
	if err != nil {
		return ServiceCenter{}, err
	}
	return out, nil
}

// UpdateServiceCenter altera os dados cadastrais e, quando informados, os contatos da oficina.
func (s *Service) UpdateServiceCenter(ctx context.Context, scope kxdb.Scope, id string, in ServiceCenterUpdateInput) (ServiceCenter, error) {
	cid, err := parseID(id)
	if err != nil {
		return ServiceCenter{}, err
	}
	clean, err := validateServiceCenterForWrite(in.ServiceCenter)
	if err != nil {
		return ServiceCenter{}, err
	}
	segments := make([]string, 0, len(clean.Segments))
	for _, seg := range clean.Segments {
		if trimmed := strings.TrimSpace(seg); trimmed != "" {
			segments = append(segments, trimmed)
		}
	}
	if len(segments) == 0 {
		segments = []string{"Geral"}
	}
	clean.Segments = segments

	var emails *[]string
	if in.ContactEmails != nil {
		normalized, err := normalizeEmails(*in.ContactEmails)
		if err != nil {
			return ServiceCenter{}, err
		}
		emails = &normalized
	}
	var whats *string
	if in.WhatsApp != nil {
		w := strings.TrimSpace(*in.WhatsApp)
		if err := ValidatePhone(w, false); err != nil {
			return ServiceCenter{}, err
		}
		whats = &w
	}

	var out ServiceCenter
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var updatedID string
		err := tx.QueryRow(ctx, `
		  update service_centers
		     set name = $2,
		         cnpj = $3,
		         city = $4,
		         state = $5,
		         lat = case when $6::float8 = 0 and $7::float8 = 0 then lat else $6 end,
		         lng = case when $6::float8 = 0 and $7::float8 = 0 then lng else $7 end,
		         distance_km = case when $8::float8 = 0 then distance_km else $8 end,
		         segments = $9,
		         capacity_boxes = case when $10::int <= 0 then capacity_boxes else $10 end,
		         phone = $11,
		         updated_at = now()
		   where id = $1::uuid
		   returning id::text`,
			cid, clean.Name, clean.CNPJ, clean.City, clean.State,
			clean.Lat, clean.Lng, clean.DistanceKM, clean.Segments, clean.CapacityBoxes, clean.Phone,
		).Scan(&updatedID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}
		if emails != nil {
			if _, err := tx.Exec(ctx, `update service_centers set contact_emails = $2, updated_at = now() where id = $1::uuid`, updatedID, *emails); err != nil {
				return mapWriteError(err)
			}
		}
		if whats != nil {
			if _, err := tx.Exec(ctx, `update service_centers set whatsapp = $2, updated_at = now() where id = $1::uuid`, updatedID, *whats); err != nil {
				return mapWriteError(err)
			}
		}
		out, err = scanServiceCenter(tx.QueryRow(ctx, serviceCenterSelect+` where sc.id = $1::uuid`, updatedID))
		return err
	})
	if err != nil {
		return ServiceCenter{}, err
	}
	return out, nil
}

// DeleteServiceCenter exclui a oficina quando ela não tem O.S., link, orçamento ou avaliação ligada.
func (s *Service) DeleteServiceCenter(ctx context.Context, scope kxdb.Scope, id string) error {
	cid, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var name string
		if err := tx.QueryRow(ctx, `select name from service_centers where id = $1::uuid for update`, cid).Scan(&name); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		var hasOrders bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from service_orders where workshop_id = $1::uuid)`, cid).Scan(&hasOrders); err != nil {
			return err
		}
		if hasOrders {
			return friendly(serviceCenterHasOrdersMsg)
		}
		var hasHistory bool
		if err := tx.QueryRow(ctx, `
		  select exists (select 1 from service_order_links where service_center_id = $1::uuid)
		      or exists (select 1 from service_center_feedback where service_center_id = $1::uuid)
		      or exists (select 1 from budgets where workshop_id = $1::uuid)`, cid).Scan(&hasHistory); err != nil {
			return err
		}
		if hasHistory {
			return friendly(serviceCenterHasHistoryMsg)
		}
		if _, err := tx.Exec(ctx, `delete from service_centers where id = $1::uuid`, cid); err != nil {
			var pgErr *pgconn.PgError
			if errors.As(err, &pgErr) && pgErr.Code == "23503" {
				return friendly(serviceCenterHasHistoryMsg)
			}
			return mapWriteError(err)
		}
		return nil
	})
}

func (a *API) approveServiceCenter(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	out, err := a.svc.ApproveServiceCenter(r.Context(), p.Scope, chi.URLParam(r, "id"))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) updateServiceCenter(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	var in ServiceCenterUpdateInput
	if !decodeServiceCenterBody(w, r, &in) {
		return
	}
	out, err := a.svc.UpdateServiceCenter(r.Context(), p.Scope, chi.URLParam(r, "id"), in)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) deleteServiceCenter(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	if err := a.svc.DeleteServiceCenter(r.Context(), p.Scope, chi.URLParam(r, "id")); err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// CreateServiceOrder insere uma OS na etapa 'open' e devolve a linha completa já
// resolvida (placa, unidade, oficina). code/started_at vêm dos
// defaults da tabela.
func (s *Service) CreateServiceOrder(ctx context.Context, scope kxdb.Scope, in ServiceOrderItem) (ServiceOrderItem, error) {
	return s.CreateServiceOrderWithAppointments(ctx, scope, in, nil)
}

// CreateServiceOrderWithAppointments cria a O.S. (origin sempre internal: aberta no site) com
// os campos novos e os apontamentos informados, na mesma transação. Se o ativo já tem outra
// O.S. corretiva aberta, a nova nasce com pending_link_to apontando para a mais antiga.
func (s *Service) CreateServiceOrderWithAppointments(ctx context.Context, scope kxdb.Scope, in ServiceOrderItem, appts []AppointmentInput) (ServiceOrderItem, error) {
	if strings.TrimSpace(in.Title) == "" {
		return ServiceOrderItem{}, friendly("Informe o título da O.S.")
	}
	if in.VehicleID == "" {
		return ServiceOrderItem{}, friendly("Informe o veículo da O.S.")
	}
	kind := in.Kind
	if kind != "preventive" {
		kind = "corrective"
	}
	if err := validateCriticality(in.Criticality); err != nil {
		return ServiceOrderItem{}, err
	}
	if err := validateComplexity(in.Complexity); err != nil {
		return ServiceOrderItem{}, err
	}
	for i := range appts {
		if err := appts[i].normalize(); err != nil {
			return ServiceOrderItem{}, err
		}
	}
	category := strings.TrimSpace(in.Category)
	if category == "" && len(appts) > 0 {
		category = appts[0].Category
	}
	// categoria que a pessoa escolheu (explícita ou do primeiro apontamento) é validada contra a
	// configuração de Ordem de Serviço; o "Geral" de reserva não é escolha de ninguém
	categoryChosen := category != ""
	if category == "" {
		category = "Geral"
	}
	slaHours, err := validateServiceOrderNumbers(in.OdometerKM, in.EstimatedCost, in.SLAHours)
	if err != nil {
		return ServiceOrderItem{}, err
	}
	var out ServiceOrderItem
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		// a chave estrangeira não passa pela RLS: confere sob a RLS que o veículo e os demais
		// vínculos são da empresa antes de gravar
		for _, ref := range []struct{ table, id, msg string }{
			{"vehicles", in.VehicleID, "Veículo não encontrado."},
			{"units", in.UnitID, "Unidade não encontrada."},
			{"service_centers", in.WorkshopID, "Oficina não encontrada."},
			{"service_orders", in.ParentID, "O.S. pai não encontrada."},
		} {
			if ref.id == "" {
				continue
			}
			var found bool
			if err := tx.QueryRow(ctx, `select exists (select 1 from `+ref.table+` where id::text = $1)`, strings.ToLower(strings.TrimSpace(ref.id))).Scan(&found); err != nil {
				return mapWriteError(err)
			}
			if !found {
				return friendly(ref.msg)
			}
		}
		if err := requireActiveMember(ctx, tx, scope, in.ResponsibleID, "O responsável"); err != nil {
			return err
		}
		if err := requireActiveMember(ctx, tx, scope, in.ExecutorID, "O executor"); err != nil {
			return err
		}
		if categoryChosen {
			valid, err := ValidateCategoryTx(ctx, tx, category)
			if err != nil {
				return err
			}
			category = valid
		} else {
			category = SoftCategoryTx(ctx, tx, category)
		}
		for i := range appts {
			valid, err := ValidateCategoryTx(ctx, tx, appts[i].Category)
			if err != nil {
				return err
			}
			appts[i].Category = valid
		}
		var id string
		err := tx.QueryRow(ctx, `
		  insert into service_orders
		    (tenant_id, parent_id, vehicle_id, unit_id, kind, category, title, workshop_id,
		     odometer_km, estimated_cost, sla_hours, nc_id, checklist_id,
		     criticality, complexity, origin, responsible_id, executor_id, sos, note, created_by,
		     pending_link_to)
		  values ($1::uuid, nullif($2,'')::uuid, $3::uuid, nullif($4,'')::uuid, $5, $6, $7,
		          nullif($8,'')::uuid, $9, $10, $11, nullif($12,'')::uuid, nullif($13,'')::uuid,
		          $14, $15, 'internal', nullif($16,'')::uuid, nullif($17,'')::uuid, $18, nullif($19,''),
		          (select x.id from users x where x.id = $20::uuid),
		          case when $5 = 'corrective' and nullif($2,'') is null then
		            (select o.id from service_orders o
		              where o.vehicle_id = $3::uuid and o.kind = 'corrective'
		                and o.step not in ('completed', 'cancelled')
		              order by o.created_at, o.id limit 1) end)
		  returning id::text`,
			scope.TenantID.String(), in.ParentID, in.VehicleID, in.UnitID, kind, category, strings.TrimSpace(in.Title),
			in.WorkshopID, in.OdometerKM, in.EstimatedCost, slaHours, in.NCID, in.ChecklistID,
			in.Criticality, in.Complexity, in.ResponsibleID, in.ExecutorID, in.SOS, strings.TrimSpace(in.Note),
			scope.UserID.String(),
		).Scan(&id)
		if err != nil {
			return mapWriteError(err)
		}
		for _, a := range appts {
			if err := insertAppointment(ctx, tx, scope, id, a, false); err != nil {
				return err
			}
		}
		if err := insertHistory(ctx, tx, scope, id, "", "created", "", "open", "Aberta no site"); err != nil {
			return err
		}
		ApplyCategoryRuleSafeTx(ctx, tx, scope, id)
		if err := emitWorkOrderEvent(ctx, tx, scope, "work_order.created", id, in.VehicleID, map[string]any{"origin": "internal"}); err != nil {
			return err
		}
		out, err = scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return ServiceOrderItem{}, err
	}
	return out, nil
}

// AdvanceServiceOrder move a OS para a etapa informada; 'completed' carimba
// completed_at. Devolve a linha completa. O.S. cancelada não muda mais de etapa; para
// cancelar existe CancelServiceOrder (exige o motivo).
func (s *Service) AdvanceServiceOrder(ctx context.Context, scope kxdb.Scope, id, step string) (ServiceOrderItem, error) {
	switch step {
	case "open", "in_progress", "waiting_parts", "waiting_approval", "completed":
	case "cancelled":
		return ServiceOrderItem{}, friendly("Para cancelar a O.S., use Cancelar O.S. e informe o motivo do cancelamento.")
	default:
		return ServiceOrderItem{}, friendly("Etapa inválida.")
	}
	var out ServiceOrderItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = s.advanceServiceOrderTx(ctx, tx, scope, id, step, "")
		return err
	})
	if err != nil {
		return ServiceOrderItem{}, err
	}
	return out, nil
}

// advanceServiceOrderTx é o miolo de AdvanceServiceOrder, dentro de uma transação já aberta.
// stageID != "" também escolhe a etapa do quadro (tem de ser da situação informada); vazio deixa o
// gatilho do banco levar a O.S. para a primeira etapa da nova situação.
func (s *Service) advanceServiceOrderTx(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, id, step, stageID string) (ServiceOrderItem, error) {
	var current, currentStage, vehicleID string
	if err := tx.QueryRow(ctx, `select step, coalesce(stage_id::text, ''), vehicle_id::text from service_orders where id = $1::uuid for update`, id).Scan(&current, &currentStage, &vehicleID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ServiceOrderItem{}, ErrNotFound
		}
		return ServiceOrderItem{}, mapWriteError(err)
	}
	if current == "cancelled" {
		return ServiceOrderItem{}, friendly("Esta O.S. foi cancelada e não muda mais de etapa.")
	}
	// O.S. no fluxo da oficina: a situação muda só pelos eventos do fluxo (diagnóstico,
	// regulação, execução). Vale para o botão, para arrastar no Kanban e para robô.
	// Trocar de etapa dentro da mesma situação continua permitido.
	if current != step {
		var inWorkshopFlow bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from service_order_workshop where service_order_id = $1::uuid)`, id).Scan(&inWorkshopFlow); err != nil {
			return ServiceOrderItem{}, mapWriteError(err)
		}
		if inWorkshopFlow {
			return ServiceOrderItem{}, friendly("Esta O.S. está no fluxo da oficina: a etapa muda sozinha conforme a oficina e a regulação avançam.")
		}
	}
	_, err := tx.Exec(ctx, `
	  update service_orders
	     set step = $2,
	         stage_id = case when $3 = '' then stage_id else $3::uuid end,
	         completed_at = case when $2 = 'completed' then now() else completed_at end,
	         updated_at = now()
	   where id = $1::uuid`, id, step, stageID)
	if err != nil {
		return ServiceOrderItem{}, mapWriteError(err)
	}
	if current != step {
		if err := insertHistory(ctx, tx, scope, id, "", "step_changed", current, step, ""); err != nil {
			return ServiceOrderItem{}, err
		}
		if step == "completed" {
			if err := emitWorkOrderEvent(ctx, tx, scope, "work_order.done", id, vehicleID, nil); err != nil {
				return ServiceOrderItem{}, err
			}
			// preventiva concluída: grava a data e a KM da última preventiva (preventive_orders.go)
			if err := s.recordPreventiveOrderDone(ctx, tx, scope, id); err != nil {
				return ServiceOrderItem{}, err
			}
		}
	} else if stageID != "" && stageID != currentStage {
		// troca de etapa dentro da mesma situação: o histórico guarda os nomes das etapas
		var fromName, toName string
		_ = tx.QueryRow(ctx, `select coalesce((select name from board_stages where id = nullif($1, '')::uuid), '')`, currentStage).Scan(&fromName)
		_ = tx.QueryRow(ctx, `select coalesce((select name from board_stages where id = $1::uuid), '')`, stageID).Scan(&toName)
		if err := insertHistory(ctx, tx, scope, id, "", "step_changed", fromName, toName, boardStageDetail); err != nil {
			return ServiceOrderItem{}, err
		}
	}
	return scanServiceOrder(tx.QueryRow(ctx, serviceOrderSelect+` where o.id = $1::uuid`, id))
}

// ListParts devolve o catálogo técnico e as requisições do tenant.
func (s *Service) ListParts(ctx context.Context, scope kxdb.Scope) ([]PartCatalogItem, []PartRequestItem, error) {
	catalog := []PartCatalogItem{}
	requests := []PartRequestItem{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		catRows, err := tx.Query(ctx, `
		  select id::text, sku, name, category, brand, unit_cost::float8, sla_hours,
		         supplier_name, abc_curve, nc_category_code
		  from parts_catalog order by name`)
		if err != nil {
			return err
		}
		defer catRows.Close()
		for catRows.Next() {
			var p PartCatalogItem
			if err := catRows.Scan(&p.ID, &p.SKU, &p.Name, &p.Category, &p.Brand, &p.UnitCost,
				&p.SLAHours, &p.SupplierName, &p.ABCCurve, &p.NCCategoryCode); err != nil {
				return err
			}
			catalog = append(catalog, p)
		}
		if err := catRows.Err(); err != nil {
			return err
		}

		reqRows, err := tx.Query(ctx, partRequestSelect+` order by pr.created_at desc`)
		if err != nil {
			return err
		}
		defer reqRows.Close()
		for reqRows.Next() {
			it, err := scanPartRequest(reqRows)
			if err != nil {
				return err
			}
			requests = append(requests, it)
		}
		return reqRows.Err()
	})
	return catalog, requests, err
}

// CreatePartCatalogItem cadastra uma nova peça no catálogo técnico do tenant.
func (s *Service) CreatePartCatalogItem(ctx context.Context, scope kxdb.Scope, in PartCatalogItem) (PartCatalogItem, error) {
	if in.SKU == "" {
		return PartCatalogItem{}, validationError("sku é obrigatório")
	}
	if in.Name == "" {
		return PartCatalogItem{}, validationError("name é obrigatório")
	}
	abcCurve := in.ABCCurve
	if abcCurve != "A" && abcCurve != "B" && abcCurve != "C" {
		abcCurve = "C"
	}
	slaHours := in.SLAHours
	if slaHours <= 0 {
		slaHours = 8
	}
	var out PartCatalogItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
		  insert into parts_catalog
		    (tenant_id, sku, name, category, brand, unit_cost, sla_hours, supplier_name, abc_curve, nc_category_code)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10)
		  returning id::text, sku, name, category, brand, unit_cost::float8, sla_hours, supplier_name, abc_curve, nc_category_code`,
			scope.TenantID.String(), in.SKU, in.Name, in.Category, in.Brand, in.UnitCost, slaHours, in.SupplierName, abcCurve, in.NCCategoryCode,
		).Scan(&out.ID, &out.SKU, &out.Name, &out.Category, &out.Brand, &out.UnitCost, &out.SLAHours, &out.SupplierName, &out.ABCCurve, &out.NCCategoryCode)
		if err != nil {
			return mapWriteError(err)
		}
		return nil
	})
	if err != nil {
		return PartCatalogItem{}, err
	}
	return out, nil
}

const partRequestSelect = `
  select pr.id::text, pr.code, pr.part_id::text, coalesce(pc.name, ''), coalesce(pc.sku, ''),
         pr.vehicle_id::text, coalesce(v.plate, ''), coalesce(pr.unit_id::text, ''), coalesce(u.name, ''),
         pr.quantity, pr.unit_cost::float8, pr.total_cost::float8, pr.status,
         coalesce(wo.code, ''), pr.created_at
  from part_requests pr
  left join parts_catalog pc on pc.id = pr.part_id
  left join vehicles v on v.id = pr.vehicle_id
  left join units u on u.id = pr.unit_id
  left join service_orders wo on wo.id = pr.work_order_id`

func scanPartRequest(row pgx.Row) (PartRequestItem, error) {
	var it PartRequestItem
	var createdAt time.Time
	if err := row.Scan(&it.ID, &it.Code, &it.PartID, &it.PartName, &it.PartSKU,
		&it.VehicleID, &it.VehiclePlate, &it.UnitID, &it.UnitName,
		&it.Quantity, &it.UnitCost, &it.TotalCost, &it.Status, &it.WorkOrderCode, &createdAt); err != nil {
		return PartRequestItem{}, err
	}
	it.CreatedAt = createdAt.UTC().Format(time.RFC3339)
	return it, nil
}

// CreatePartRequest registra uma requisição, resolvendo custo unitário e total
// pelo catálogo. Peça inexistente no tenant → ErrNotFound.
func (s *Service) CreatePartRequest(ctx context.Context, scope kxdb.Scope, in PartRequestItem) (PartRequestItem, error) {
	if in.PartID == "" {
		return PartRequestItem{}, validationError("part_id é obrigatório")
	}
	if in.VehicleID == "" {
		return PartRequestItem{}, validationError("vehicle_id é obrigatório")
	}
	if in.Quantity <= 0 {
		return PartRequestItem{}, validationError("quantity deve ser maior que zero")
	}
	var out PartRequestItem
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var id string
		err := tx.QueryRow(ctx, `
		  insert into part_requests (tenant_id, part_id, vehicle_id, unit_id, quantity, unit_cost, total_cost, status)
		  select $1::uuid, pc.id, $3::uuid, nullif($4,'')::uuid, $5::int, pc.unit_cost, pc.unit_cost * $5::int, 'pending'
		  from parts_catalog pc where pc.id = $2::uuid
		  returning id::text`,
			scope.TenantID.String(), in.PartID, in.VehicleID, in.UnitID, in.Quantity,
		).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}
		out, err = scanPartRequest(tx.QueryRow(ctx, partRequestSelect+` where pr.id = $1::uuid`, id))
		return err
	})
	if err != nil {
		return PartRequestItem{}, err
	}
	return out, nil
}

// mapWriteError traduz violações previsíveis (FK/uuid inválido) em erro de
// validação, preservando os demais como erro interno.
func mapWriteError(err error) error {
	if err == nil {
		return nil
	}
	msg := err.Error()
	switch {
	case strings.Contains(msg, "invalid input syntax for type uuid"):
		return validationError("identificador inválido")
	case strings.Contains(msg, "violates foreign key constraint"):
		return validationError("referência inexistente (veículo, oficina ou peça)")
	case strings.Contains(msg, "violates unique constraint"):
		return validationError("registro duplicado")
	default:
		return err
	}
}
