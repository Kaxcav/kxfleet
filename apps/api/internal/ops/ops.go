package ops

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	kxdb "kxfleet/api/internal/platform/db"
)

var (
	ErrNotFound   = errors.New("ops: registro não encontrado")
	ErrValidation = errors.New("ops: requisição inválida")
)

type KanbanColumn struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Position int    `json:"position"`
	SLAHours int    `json:"sla_hours"`
	WIPLimit int    `json:"wip_limit,omitempty"`
}

type KanbanTask struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Done  bool   `json:"done"`
}

type KanbanComment struct {
	ID         string   `json:"id"`
	AuthorName string   `json:"author_name"`
	Body       string   `json:"body"`
	Mentions   []string `json:"mentions"`
	CreatedAt  string   `json:"created_at"`
}

type KanbanCard struct {
	ID             string          `json:"id"`
	BoardID        string          `json:"board_id"`
	ColumnID       string          `json:"column_id"`
	VehicleID      string          `json:"vehicle_id"`
	VehiclePlate   string          `json:"vehicle_plate"`
	UnitID         string          `json:"unit_id"`
	UnitName       string          `json:"unit_name"`
	Title          string          `json:"title"`
	Description    string          `json:"description"`
	Priority       string          `json:"priority"`
	SLADueAt       string          `json:"sla_due_at"`
	SLABreached    bool            `json:"sla_breached"`
	Tags           []string        `json:"tags"`
	AssigneeName   string          `json:"assignee_name"`
	WorkOrderID    string          `json:"work_order_id,omitempty"`
	NCID           string          `json:"nc_id,omitempty"`
	Tasks          []KanbanTask    `json:"tasks"`
	Comments       []KanbanComment `json:"comments"`
	EnteredStageAt string          `json:"entered_stage_at"`
	CreatedAt      string          `json:"created_at"`
}

type KanbanBoard struct {
	ID          string         `json:"id"`
	TenantID    string         `json:"tenant_id"`
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Kind        string         `json:"kind"`
	Columns     []KanbanColumn `json:"columns"`
	Cards       []KanbanCard   `json:"cards"`
}

type OffenderMetric struct {
	SubjectID      string  `json:"subject_id"`
	SubjectLabel   string  `json:"subject_label"`
	UnitName       string  `json:"unit_name"`
	Category       string  `json:"category"`
	Breaches       int     `json:"breaches"`
	AvgDelayHours  float64 `json:"avg_delay_hours"`
	MTTRHours      float64 `json:"mttr_hours"`
	RecurrentCount int     `json:"recurrent_count"`
}

type ServiceOrderChatMessage struct {
	ID        string `json:"id"`
	Sender    string `json:"sender"`
	Role      string `json:"role"`
	Text      string `json:"text"`
	CreatedAt string `json:"created_at"`
}

type ServiceOrderItem struct {
	ID            string                    `json:"id"`
	Code          string                    `json:"code"`
	ParentID      string                    `json:"parent_id,omitempty"`
	VehicleID     string                    `json:"vehicle_id"`
	VehiclePlate  string                    `json:"vehicle_plate"`
	UnitID        string                    `json:"unit_id"`
	UnitName      string                    `json:"unit_name"`
	Kind          string                    `json:"kind"`
	Category      string                    `json:"category"`
	Step          string                    `json:"step"`
	Title         string                    `json:"title"`
	WorkshopID    string                    `json:"workshop_id"`
	WorkshopName  string                    `json:"workshop_name"`
	OdometerKM    int                       `json:"odometer_km"`
	EstimatedCost float64                   `json:"estimated_cost"`
	ActualCost    float64                   `json:"actual_cost"`
	SLAHours      int                       `json:"sla_hours"`
	StartedAt     string                    `json:"started_at"`
	CompletedAt   string                    `json:"completed_at,omitempty"`
	ChecklistID   string                    `json:"checklist_id,omitempty"`
	NCID          string                    `json:"nc_id,omitempty"`
	ExternalToken string                    `json:"external_token,omitempty"`
	ChildrenCount int                       `json:"children_count"`
	ChatMessages  []ServiceOrderChatMessage `json:"chat_messages"`
}

type ServiceCenter struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	CNPJ          string   `json:"cnpj"`
	City          string   `json:"city"`
	State         string   `json:"state"`
	Lat           float64  `json:"lat"`
	Lng           float64  `json:"lng"`
	DistanceKM    float64  `json:"distance_km"`
	Rating        float64  `json:"rating"`
	Segments      []string `json:"segments"`
	ActiveOrders  int      `json:"active_orders"`
	CapacityBoxes int      `json:"capacity_boxes"`
	Phone         string   `json:"phone"`
	Homologated   bool     `json:"homologated"`
}

type Distributor struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	CNPJ             string   `json:"cnpj"`
	City             string   `json:"city"`
	State            string   `json:"state"`
	Lat              float64  `json:"lat"`
	Lng              float64  `json:"lng"`
	DistanceKM       float64  `json:"distance_km"`
	Rating           float64  `json:"rating"`
	Categories       []string `json:"categories"`
	LeadDays         int      `json:"lead_days"`
	OnTimePct        float64  `json:"on_time_pct"`
	WarrantyOpen     int      `json:"warranty_open"`
	HomologatedSince string   `json:"homologated_since"`
}

type PreventiveSequenceStep struct {
	Order                 int     `json:"order"`
	Label                 string  `json:"label"`
	Multiplier            float64 `json:"multiplier"`
	ChecklistTemplateName string  `json:"checklist_template_name"`
	ItemsCount            int     `json:"items_count"`
}

type PreventivePlan struct {
	ID             string                   `json:"id"`
	Name           string                   `json:"name"`
	VehicleKind    string                   `json:"vehicle_kind"`
	BrandModel     string                   `json:"brand_model"`
	IntervalKM     int                      `json:"interval_km"`
	IntervalHours  int                      `json:"interval_hours"`
	IntervalDays   int                      `json:"interval_days"`
	WarningKM      int                      `json:"warning_km"`
	SequenceSteps  []PreventiveSequenceStep `json:"sequence_steps"`
	ActiveVehicles int                      `json:"active_vehicles"`
	Enabled        bool                     `json:"enabled"`
}

type PreventiveCalculator struct {
	ID                string `json:"id"`
	Name              string `json:"name"`
	PlanID            string `json:"plan_id"`
	PlanName          string `json:"plan_name"`
	TriggerMode       string `json:"trigger_mode"`
	AutoOpenOS        bool   `json:"auto_open_os"`
	Enabled           bool   `json:"enabled"`
	LastRunAt         string `json:"last_run_at"`
	EvaluatedVehicles int    `json:"evaluated_vehicles"`
	TriggeredCount    int    `json:"triggered_count"`
}

type PreventiveStatusRow struct {
	VehicleID     string `json:"vehicle_id"`
	VehiclePlate  string `json:"vehicle_plate"`
	FleetNumber   string `json:"fleet_number"`
	UnitName      string `json:"unit_name"`
	PlanName      string `json:"plan_name"`
	CurrentKM     int    `json:"current_km"`
	LastServiceKM int    `json:"last_service_km"`
	NextServiceKM int    `json:"next_service_km"`
	RemainingKM   int    `json:"remaining_km"`
	Status        string `json:"status"`
	NextStepLabel string `json:"next_step_label"`
}

type PartCatalogItem struct {
	ID             string  `json:"id"`
	SKU            string  `json:"sku"`
	Name           string  `json:"name"`
	Category       string  `json:"category"`
	Brand          string  `json:"brand"`
	UnitCost       float64 `json:"unit_cost"`
	SLAHours       int     `json:"sla_hours"`
	SupplierName   string  `json:"supplier_name"`
	ABCCurve       string  `json:"abc_curve"`
	NCCategoryCode string  `json:"nc_category_code"`
}

type PartRequestItem struct {
	ID            string  `json:"id"`
	Code          string  `json:"code"`
	PartID        string  `json:"part_id"`
	PartName      string  `json:"part_name"`
	PartSKU       string  `json:"part_sku"`
	VehicleID     string  `json:"vehicle_id"`
	VehiclePlate  string  `json:"vehicle_plate"`
	UnitID        string  `json:"unit_id"`
	UnitName      string  `json:"unit_name"`
	Quantity      int     `json:"quantity"`
	UnitCost      float64 `json:"unit_cost"`
	TotalCost     float64 `json:"total_cost"`
	Status        string  `json:"status"`
	WorkOrderCode string  `json:"work_order_code,omitempty"`
	CreatedAt     string  `json:"created_at"`
}

type StockInventoryItem struct {
	ID             string  `json:"id"`
	PartID         string  `json:"part_id"`
	SKU            string  `json:"sku"`
	Name           string  `json:"name"`
	UnitID         string  `json:"unit_id"`
	UnitName       string  `json:"unit_name"`
	Aisle          string  `json:"aisle"`
	Shelf          string  `json:"shelf"`
	Bin            string  `json:"bin"`
	ABCCurve       string  `json:"abc_curve"`
	Balance        int     `json:"balance"`
	Reserved       int     `json:"reserved"`
	Minimum        int     `json:"minimum"`
	ReorderPoint   int     `json:"reorder_point"`
	UnitCost       float64 `json:"unit_cost"`
	QRCode         string  `json:"qr_code"`
	LabelPrintedAt string  `json:"label_printed_at,omitempty"`
}

type StockMovement struct {
	ID            string `json:"id"`
	StockItemID   string `json:"stock_item_id"`
	PartName      string `json:"part_name"`
	SKU           string `json:"sku"`
	UnitName      string `json:"unit_name"`
	Kind          string `json:"kind"`
	Stage         string `json:"stage"`
	Quantity      int    `json:"quantity"`
	VehiclePlate  string `json:"vehicle_plate,omitempty"`
	WorkOrderCode string `json:"work_order_code,omitempty"`
	ActorName     string `json:"actor_name"`
	OccurredAt    string `json:"occurred_at"`
}

type AcquisitionQuoteCell struct {
	SupplierID   string  `json:"supplier_id"`
	SupplierName string  `json:"supplier_name"`
	ItemID       string  `json:"item_id"`
	UnitPrice    float64 `json:"unit_price"`
	LeadDays     int     `json:"lead_days"`
	BrandOffered string  `json:"brand_offered"`
	InStock      bool    `json:"in_stock"`
	Selected     bool    `json:"selected,omitempty"`
}

type AcquisitionItem struct {
	ID             string  `json:"id"`
	PartID         string  `json:"part_id"`
	SKU            string  `json:"sku"`
	Name           string  `json:"name"`
	Quantity       int     `json:"quantity"`
	ReferencePrice float64 `json:"reference_price"`
}

type AcquisitionChat struct {
	ID        string `json:"id"`
	Channel   string `json:"channel"`
	Author    string `json:"author"`
	Message   string `json:"message"`
	CreatedAt string `json:"created_at"`
}

type AcquisitionOrder struct {
	ID                    string                 `json:"id"`
	Code                  string                 `json:"code"`
	Title                 string                 `json:"title"`
	UnitID                string                 `json:"unit_id"`
	UnitName              string                 `json:"unit_name"`
	VehiclePlate          string                 `json:"vehicle_plate,omitempty"`
	WorkOrderCode         string                 `json:"work_order_code,omitempty"`
	Phase                 string                 `json:"phase"`
	Priority              string                 `json:"priority"`
	CreatedAt             string                 `json:"created_at"`
	Items                 []AcquisitionItem      `json:"items"`
	Quotes                []AcquisitionQuoteCell `json:"quotes"`
	Chats                 []AcquisitionChat      `json:"chats"`
	PurchaseOrderCode     string                 `json:"purchase_order_code,omitempty"`
	NFNumber              string                 `json:"nf_number,omitempty"`
	NFKey                 string                 `json:"nf_key,omitempty"`
	ExternalSupplierToken string                 `json:"external_supplier_token"`
}

type BestMixAllocation struct {
	ItemID       string  `json:"item_id"`
	ItemName     string  `json:"item_name"`
	Quantity     int     `json:"quantity"`
	SupplierID   string  `json:"supplier_id"`
	SupplierName string  `json:"supplier_name"`
	UnitPrice    float64 `json:"unit_price"`
	TotalPrice   float64 `json:"total_price"`
	LeadDays     int     `json:"lead_days"`
}

type BestMixPrice struct {
	Total       float64             `json:"total"`
	MaxLeadDays int                 `json:"max_lead_days"`
	Savings     float64             `json:"savings"`
	SavingsPct  float64             `json:"savings_pct"`
	Allocations []BestMixAllocation `json:"allocations"`
}

type BestMixDelivery struct {
	Total       float64             `json:"total"`
	MaxLeadDays int                 `json:"max_lead_days"`
	Savings     float64             `json:"savings"`
	Allocations []BestMixAllocation `json:"allocations"`
}

type BestMixSingleSupplier struct {
	SupplierID   string  `json:"supplier_id"`
	SupplierName string  `json:"supplier_name"`
	Total        float64 `json:"total"`
	MaxLeadDays  int     `json:"max_lead_days"`
}

type BestMixResult struct {
	AcquisitionID      string                `json:"acquisition_id"`
	ReferenceTotal     float64               `json:"reference_total"`
	LowestPriceMix     BestMixPrice          `json:"lowest_price_mix"`
	FastestDeliveryMix BestMixDelivery       `json:"fastest_delivery_mix"`
	SingleSupplierBest BestMixSingleSupplier `json:"single_supplier_best"`
}

type BudgetApproval struct {
	ID            string  `json:"id"`
	Code          string  `json:"code"`
	WorkOrderCode string  `json:"work_order_code"`
	VehiclePlate  string  `json:"vehicle_plate"`
	WorkshopName  string  `json:"workshop_name"`
	TotalParts    float64 `json:"total_parts"`
	TotalLabor    float64 `json:"total_labor"`
	TotalAmount   float64 `json:"total_amount"`
	Status        string  `json:"status"`
	Requires2FA   bool    `json:"requires_2fa"`
	ExternalToken string  `json:"external_token"`
	CreatedAt     string  `json:"created_at"`
}

type RobotNode struct {
	NodeKey      string         `json:"node_key"`
	NodeKind     string         `json:"node_kind"`
	Type         string         `json:"type"`
	Label        string         `json:"label"`
	Config       map[string]any `json:"config"`
	ParentKeys   []string       `json:"parent_keys"`
	ChildrenKeys []string       `json:"children_keys"`
}

type AutomationRobot struct {
	ID             string      `json:"id"`
	Name           string      `json:"name"`
	Description    string      `json:"description"`
	Enabled        bool        `json:"enabled"`
	TriggerSummary string      `json:"trigger_summary"`
	RunsCount      int         `json:"runs_count"`
	LastRunAt      string      `json:"last_run_at"`
	LastStatus     string      `json:"last_status"`
	Nodes          []RobotNode `json:"nodes"`
}

type FinancialInvoice struct {
	ID               string  `json:"id"`
	NFNumber         string  `json:"nf_number"`
	NFSeries         string  `json:"nf_series"`
	AccessKey        string  `json:"access_key"`
	SupplierName     string  `json:"supplier_name"`
	UnitName         string  `json:"unit_name"`
	WorkOrderCode    string  `json:"work_order_code"`
	BudgetCode       string  `json:"budget_code"`
	AcquisitionCode  string  `json:"acquisition_code,omitempty"`
	OSAmount         float64 `json:"os_amount"`
	BudgetAmount     float64 `json:"budget_amount"`
	NFAmount         float64 `json:"nf_amount"`
	DivergenceAmount float64 `json:"divergence_amount"`
	MatchStatus      string  `json:"match_status"`
	IssuedAt         string  `json:"issued_at"`
	DueAt            string  `json:"due_at"`
}

type DriverRecord struct {
	ID               string `json:"id"`
	Name             string `json:"name"`
	CPFMasked        string `json:"cpf_masked"`
	CNHNumber        string `json:"cnh_number"`
	CNHCategory      string `json:"cnh_category"`
	CNHExpiresAt     string `json:"cnh_expires_at"`
	UnitName         string `json:"unit_name"`
	Phone            string `json:"phone"`
	Status           string `json:"status"`
	Score            int    `json:"score"`
	InspectionsCount int    `json:"inspections_count"`
}

type CustomFieldDef struct {
	ID                    string   `json:"id"`
	Code                  string   `json:"code"`
	Label                 string   `json:"label"`
	Entity                string   `json:"entity"`
	GroupName             string   `json:"group_name"`
	FieldType             string   `json:"field_type"`
	Required              bool     `json:"required"`
	Options               []string `json:"options"`
	AutoUpdatedByQuestion string   `json:"auto_updated_by_question,omitempty"`
}

type CommTemplate struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Channel      string   `json:"channel"`
	EventTrigger string   `json:"event_trigger"`
	Subject      string   `json:"subject"`
	BodyTemplate string   `json:"body_template"`
	Variables    []string `json:"variables"`
	UpdatedAt    string   `json:"updated_at"`
}

type BulkUploadJob struct {
	ID            string `json:"id"`
	Entity        string `json:"entity"`
	Filename      string `json:"filename"`
	TotalRows     int    `json:"total_rows"`
	ProcessedRows int    `json:"processed_rows"`
	ErrorRows     int    `json:"error_rows"`
	Status        string `json:"status"`
	CreatedAt     string `json:"created_at"`
}

type VisualAiModel struct {
	ID                  string  `json:"id"`
	Name                string  `json:"name"`
	Category            string  `json:"category"`
	Version             string  `json:"version"`
	PrecisionPct        float64 `json:"precision_pct"`
	RecallPct           float64 `json:"recall_pct"`
	InspectionsAnalyzed int     `json:"inspections_analyzed"`
	AnomaliesDetected   int     `json:"anomalies_detected"`
	AutoBlockOnCritical bool    `json:"auto_block_on_critical"`
	Status              string  `json:"status"`
}

type ExternalPortalPayload struct {
	Token       string         `json:"token"`
	Scope       string         `json:"scope"`
	TenantName  string         `json:"tenant_name"`
	Title       string         `json:"title"`
	Subtitle    string         `json:"subtitle"`
	Status      string         `json:"status"`
	ExpiresAt   string         `json:"expires_at"`
	Requires2FA bool           `json:"requires_2fa"`
	Data        map[string]any `json:"data"`
}

type TenantOpsState struct {
	TenantID        string                 `json:"tenant_id"`
	Boards          []KanbanBoard          `json:"boards"`
	Offenders       []OffenderMetric       `json:"offenders"`
	ServiceOrders   []ServiceOrderItem     `json:"service_orders"`
	ServiceCenters  []ServiceCenter        `json:"service_centers"`
	Distributors    []Distributor          `json:"distributors"`
	PreventivePlans []PreventivePlan       `json:"preventive_plans"`
	Calculators     []PreventiveCalculator `json:"calculators"`
	PreventiveRuler []PreventiveStatusRow  `json:"preventive_ruler"`
	Parts           []PartCatalogItem      `json:"parts"`
	PartRequests    []PartRequestItem      `json:"part_requests"`
	StockItems      []StockInventoryItem   `json:"stock_items"`
	StockMovements  []StockMovement        `json:"stock_movements"`
	Acquisitions    []AcquisitionOrder     `json:"acquisitions"`
	Budgets         []BudgetApproval       `json:"budgets"`
	Robots          []AutomationRobot      `json:"robots"`
	Invoices        []FinancialInvoice     `json:"invoices"`
	Drivers         []DriverRecord         `json:"drivers"`
	CustomFields    []CustomFieldDef       `json:"custom_fields"`
	CommTemplates   []CommTemplate         `json:"comm_templates"`
	Uploads         []BulkUploadJob        `json:"uploads"`
	MLModels        []VisualAiModel        `json:"ml_models"`
}

type Service struct {
	mu     sync.RWMutex
	states map[string]*TenantOpsState
	pools  *kxdb.Pools
}

func NewService(pools *kxdb.Pools) *Service {
	return &Service{states: make(map[string]*TenantOpsState), pools: pools}
}

func (s *Service) dbPool() *pgxpool.Pool {
	if s.pools == nil {
		return nil
	}
	if s.pools.Worker != nil {
		return s.pools.Worker
	}
	return s.pools.API
}

func (s *Service) view(ctx context.Context, tenantID string, fn func(*TenantOpsState) error) error {
	s.mu.Lock()
	state, err := s.stateLocked(ctx, tenantID)
	if err != nil {
		s.mu.Unlock()
		return err
	}
	snapshot, err := cloneValue(*state)
	s.mu.Unlock()
	if err != nil {
		return fmt.Errorf("ops: copiar estado: %w", err)
	}
	return fn(&snapshot)
}

func (s *Service) update(ctx context.Context, tenantID string, fn func(*TenantOpsState) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	state, err := s.stateLocked(ctx, tenantID)
	if err != nil {
		return err
	}
	var before []byte
	if s.dbPool() != nil {
		before, err = json.Marshal(state)
		if err != nil {
			return fmt.Errorf("ops: preparar estado: %w", err)
		}
	}
	if err := fn(state); err != nil {
		return err
	}
	if s.dbPool() == nil {
		return nil
	}
	if err := s.saveLocked(ctx, tenantID, state); err != nil {
		if restoreErr := json.Unmarshal(before, state); restoreErr != nil {
			return errors.Join(err, fmt.Errorf("ops: restaurar estado em memória: %w", restoreErr))
		}
		return err
	}
	return nil
}

func (s *Service) stateLocked(ctx context.Context, tenantID string) (*TenantOpsState, error) {
	if s.states == nil {
		s.states = make(map[string]*TenantOpsState)
	}
	if state := s.states[tenantID]; state != nil {
		return state, nil
	}
	state := newTenantSeed(tenantID)
	pool := s.dbPool()
	if pool != nil {
		if _, err := pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS ops_tenant_state (
			tenant_id text primary key,
			state_json jsonb not null,
			updated_at timestamptz not null default now()
		)`); err != nil {
			return nil, fmt.Errorf("ops: criar tabela de estado: %w", err)
		}
		var raw []byte
		err := pool.QueryRow(ctx, `SELECT state_json FROM ops_tenant_state WHERE tenant_id = $1`, tenantID).Scan(&raw)
		switch {
		case err == nil:
			if err := json.Unmarshal(raw, state); err != nil {
				return nil, fmt.Errorf("ops: decodificar estado do tenant: %w", err)
			}
			normalizeState(state, tenantID)
		case errors.Is(err, pgx.ErrNoRows):
			if err := s.saveLocked(ctx, tenantID, state); err != nil {
				return nil, err
			}
		default:
			return nil, fmt.Errorf("ops: carregar estado do tenant: %w", err)
		}
	}
	s.states[tenantID] = state
	return state, nil
}

func (s *Service) saveLocked(ctx context.Context, tenantID string, state *TenantOpsState) error {
	pool := s.dbPool()
	if pool == nil {
		return nil
	}
	raw, err := json.Marshal(state)
	if err != nil {
		return fmt.Errorf("ops: serializar estado: %w", err)
	}
	_, err = pool.Exec(ctx, `INSERT INTO ops_tenant_state (tenant_id, state_json, updated_at)
		VALUES ($1, $2::jsonb, now())
		ON CONFLICT (tenant_id) DO UPDATE SET state_json = EXCLUDED.state_json, updated_at = now()`, tenantID, raw)
	if err != nil {
		return fmt.Errorf("ops: salvar estado do tenant: %w", err)
	}
	return nil
}

func cloneValue[T any](value T) (T, error) {
	var out T
	raw, err := json.Marshal(value)
	if err != nil {
		return out, err
	}
	err = json.Unmarshal(raw, &out)
	return out, err
}

func ComputeBestMix(acq AcquisitionOrder) BestMixResult {
	result := BestMixResult{AcquisitionID: acq.ID}
	result.LowestPriceMix.Allocations = make([]BestMixAllocation, 0, len(acq.Items))
	result.FastestDeliveryMix.Allocations = make([]BestMixAllocation, 0, len(acq.Items))

	for _, item := range acq.Items {
		result.ReferenceTotal += item.ReferencePrice * float64(item.Quantity)
		var cheapest, fastest *AcquisitionQuoteCell
		for i := range acq.Quotes {
			quote := &acq.Quotes[i]
			if quote.ItemID != item.ID {
				continue
			}
			if cheapest == nil || quote.UnitPrice < cheapest.UnitPrice ||
				(quote.UnitPrice == cheapest.UnitPrice && quote.LeadDays < cheapest.LeadDays) {
				cheapest = quote
			}
			if fastest == nil || quote.LeadDays < fastest.LeadDays ||
				(quote.LeadDays == fastest.LeadDays && quote.UnitPrice < fastest.UnitPrice) {
				fastest = quote
			}
		}
		if cheapest != nil {
			allocation := bestMixAllocation(item, *cheapest)
			result.LowestPriceMix.Allocations = append(result.LowestPriceMix.Allocations, allocation)
			result.LowestPriceMix.Total += allocation.TotalPrice
			if allocation.LeadDays > result.LowestPriceMix.MaxLeadDays {
				result.LowestPriceMix.MaxLeadDays = allocation.LeadDays
			}
		}
		if fastest != nil {
			allocation := bestMixAllocation(item, *fastest)
			result.FastestDeliveryMix.Allocations = append(result.FastestDeliveryMix.Allocations, allocation)
			result.FastestDeliveryMix.Total += allocation.TotalPrice
			if allocation.LeadDays > result.FastestDeliveryMix.MaxLeadDays {
				result.FastestDeliveryMix.MaxLeadDays = allocation.LeadDays
			}
		}
	}

	result.LowestPriceMix.Savings = savings(result.ReferenceTotal, result.LowestPriceMix.Total)
	if result.ReferenceTotal > 0 {
		result.LowestPriceMix.SavingsPct = result.LowestPriceMix.Savings / result.ReferenceTotal * 100
	}
	result.FastestDeliveryMix.Savings = savings(result.ReferenceTotal, result.FastestDeliveryMix.Total)

	suppliers := make(map[string]string)
	quotesBySupplierItem := make(map[string]map[string]AcquisitionQuoteCell)
	supplierOrder := make([]string, 0)
	for _, quote := range acq.Quotes {
		if _, ok := suppliers[quote.SupplierID]; !ok {
			supplierOrder = append(supplierOrder, quote.SupplierID)
		}
		suppliers[quote.SupplierID] = quote.SupplierName
		if quotesBySupplierItem[quote.SupplierID] == nil {
			quotesBySupplierItem[quote.SupplierID] = make(map[string]AcquisitionQuoteCell)
		}
		if current, ok := quotesBySupplierItem[quote.SupplierID][quote.ItemID]; !ok || quote.UnitPrice < current.UnitPrice {
			quotesBySupplierItem[quote.SupplierID][quote.ItemID] = quote
		}
	}
	bestTotal := 0.0
	for _, supplierID := range supplierOrder {
		quotes := quotesBySupplierItem[supplierID]
		total := 0.0
		maxLead := 0
		complete := true
		for _, item := range acq.Items {
			quote, ok := quotes[item.ID]
			if !ok {
				complete = false
				break
			}
			total += quote.UnitPrice * float64(item.Quantity)
			if quote.LeadDays > maxLead {
				maxLead = quote.LeadDays
			}
		}
		if !complete {
			continue
		}
		if result.SingleSupplierBest.SupplierID == "" || total < bestTotal {
			bestTotal = total
			result.SingleSupplierBest = BestMixSingleSupplier{
				SupplierID: supplierID, SupplierName: suppliers[supplierID], Total: total, MaxLeadDays: maxLead,
			}
		}
	}
	return result
}

func bestMixAllocation(item AcquisitionItem, quote AcquisitionQuoteCell) BestMixAllocation {
	return BestMixAllocation{
		ItemID: item.ID, ItemName: item.Name, Quantity: item.Quantity,
		SupplierID: quote.SupplierID, SupplierName: quote.SupplierName,
		UnitPrice: quote.UnitPrice, TotalPrice: quote.UnitPrice * float64(item.Quantity), LeadDays: quote.LeadDays,
	}
}

func savings(reference, total float64) float64 {
	if reference <= total {
		return 0
	}
	return reference - total
}

func nowISO() string { return time.Now().UTC().Format(time.RFC3339Nano) }

func newID(prefix string) string { return prefix + "-" + uuid.NewString() }

func normalizeState(state *TenantOpsState, tenantID string) {
	state.TenantID = tenantID
	if state.Boards == nil {
		state.Boards = []KanbanBoard{}
	}
	if state.Offenders == nil {
		state.Offenders = []OffenderMetric{}
	}
	if state.ServiceOrders == nil {
		state.ServiceOrders = []ServiceOrderItem{}
	}
	if state.ServiceCenters == nil {
		state.ServiceCenters = []ServiceCenter{}
	}
	if state.Distributors == nil {
		state.Distributors = []Distributor{}
	}
	if state.PreventivePlans == nil {
		state.PreventivePlans = []PreventivePlan{}
	}
	if state.Calculators == nil {
		state.Calculators = []PreventiveCalculator{}
	}
	if state.PreventiveRuler == nil {
		state.PreventiveRuler = []PreventiveStatusRow{}
	}
	if state.Parts == nil {
		state.Parts = []PartCatalogItem{}
	}
	if state.PartRequests == nil {
		state.PartRequests = []PartRequestItem{}
	}
	if state.StockItems == nil {
		state.StockItems = []StockInventoryItem{}
	}
	if state.StockMovements == nil {
		state.StockMovements = []StockMovement{}
	}
	if state.Acquisitions == nil {
		state.Acquisitions = []AcquisitionOrder{}
	}
	if state.Budgets == nil {
		state.Budgets = []BudgetApproval{}
	}
	if state.Robots == nil {
		state.Robots = []AutomationRobot{}
	}
	if state.Invoices == nil {
		state.Invoices = []FinancialInvoice{}
	}
	if state.Drivers == nil {
		state.Drivers = []DriverRecord{}
	}
	if state.CustomFields == nil {
		state.CustomFields = []CustomFieldDef{}
	}
	if state.CommTemplates == nil {
		state.CommTemplates = []CommTemplate{}
	}
	if state.Uploads == nil {
		state.Uploads = []BulkUploadJob{}
	}
	if state.MLModels == nil {
		state.MLModels = []VisualAiModel{}
	}
}

func newTenantSeed(tenantID string) *TenantOpsState {
	now := time.Now().UTC()
	at := func(delta time.Duration) string { return now.Add(delta).Format(time.RFC3339Nano) }
	state := &TenantOpsState{
		TenantID: tenantID,
		Boards: []KanbanBoard{{
			ID: "board-manutencao", TenantID: tenantID, Name: "Gestão Diária & Manutenção Pátio",
			Description: "Fluxo operacional em tempo real com SLA por etapa, tarefas e gatilhos de OS.", Kind: "maintenance",
			Columns: []KanbanColumn{
				{ID: "col-triagem", Title: "1. Triagem / Abertas", Position: 1, SLAHours: 2, WIPLimit: 15},
				{ID: "col-box", Title: "2. Em Box / Execução", Position: 2, SLAHours: 8, WIPLimit: 10},
				{ID: "col-pecas", Title: "3. Aguardando Peças / Cotação", Position: 3, SLAHours: 12, WIPLimit: 8},
				{ID: "col-qualidade", Title: "4. Teste & Liberação", Position: 4, SLAHours: 2, WIPLimit: 10},
				{ID: "col-concluido", Title: "5. Liberado para Escala", Position: 5, SLAHours: 0},
			},
			Cards: []KanbanCard{
				{
					ID: "card-01", BoardID: "board-manutencao", ColumnID: "col-triagem", VehicleID: "vehicle-e2e",
					VehiclePlate: "ABC1D23", UnitID: "unit-sbc", UnitName: "São Bernardo/SP",
					Title:       "Freio de serviço com pedal baixo e vazamento na cuíca traseira",
					Description: "Detectado na Vistoria Pré-Viagem. Veículo bloqueado automaticamente no pátio.",
					Priority:    "critical", SLADueAt: at(-time.Hour), SLABreached: true,
					Tags: []string{"Freios", "Bloqueio Crítico", "Segurança"}, AssigneeName: "Carlos Mendes (Líder Oficina)",
					WorkOrderID: "OS-2026-0841", NCID: "nc-e2e",
					Tasks: []KanbanTask{
						{ID: "t-1", Title: "Isolar conjunto pneumático e medir pressão da linha", Done: true},
						{ID: "t-2", Title: "Substituir kit reparo da válvula relé e cuíca 30x30"},
						{ID: "t-3", Title: "Anexar foto do manômetro após teste de estanqueidade"},
					},
					Comments:       []KanbanComment{{ID: "c-1", AuthorName: "Washington Operações", Body: "@carlos.mendes priorizar este cavalo para a rota sul das 18h.", Mentions: []string{"carlos.mendes"}, CreatedAt: at(-90 * time.Minute)}},
					EnteredStageAt: at(-3 * time.Hour), CreatedAt: at(-3 * time.Hour),
				},
				{
					ID: "card-02", BoardID: "board-manutencao", ColumnID: "col-box", VehicleID: "vehicle-overdue",
					VehiclePlate: "OLD1D23", UnitID: "unit-sbc", UnitName: "São Bernardo/SP",
					Title:       "Substituição de kit contra-golpe e revisão de quinta roda",
					Description: "Folga excessiva identificada na inspeção de acoplamento.", Priority: "high",
					SLADueAt: at(2 * time.Hour), Tags: []string{"Contra-golpe", "Acoplamento"}, AssigneeName: "Marcos Ribeiro",
					WorkOrderID: "OS-2026-0842",
					Tasks: []KanbanTask{
						{ID: "t-4", Title: "Desmontar castanha e pino rei", Done: true},
						{ID: "t-5", Title: "Aplicar kit contra-golpe CG-290-01 do almoxarifado", Done: true},
						{ID: "t-6", Title: "Calibrar torque com torquímetro"},
					},
					Comments: []KanbanComment{}, EnteredStageAt: at(-2 * time.Hour), CreatedAt: at(-4 * time.Hour),
				},
				{
					ID: "card-03", BoardID: "board-manutencao", ColumnID: "col-pecas", VehicleID: "vehicle-e2e",
					VehiclePlate: "XYZ9K88", UnitID: "unit-betim", UnitName: "Betim",
					Title:       "Troca de para-brisa laminado trincado por impacto de brita",
					Description: "Aguardando aprovação técnica da Cotação ACQ-2026-019.", Priority: "medium",
					SLADueAt: at(4 * time.Hour), Tags: []string{"Cabine", "Para-brisa", "Cotação"}, AssigneeName: "Fernanda Costa",
					WorkOrderID: "OS-2026-0843",
					Tasks: []KanbanTask{
						{ID: "t-7", Title: "Solicitar cotação em 3 distribuidores", Done: true},
						{ID: "t-8", Title: "Aprovar Best-Mix e emitir pedido"},
					},
					Comments: []KanbanComment{}, EnteredStageAt: at(-time.Hour), CreatedAt: at(-5 * time.Hour),
				},
			},
		}},
		Offenders: []OffenderMetric{
			{SubjectID: "vehicle-e2e", SubjectLabel: "ABC1D23 · Volvo FH 460", UnitName: "São Bernardo/SP", Category: "Freio de serviço", Breaches: 4, AvgDelayHours: 6.4, MTTRHours: 11.2, RecurrentCount: 3},
			{SubjectID: "vehicle-overdue", SubjectLabel: "OLD1D23 · Scania R450", UnitName: "São Bernardo/SP", Category: "Contra-golpe", Breaches: 3, AvgDelayHours: 4.1, MTTRHours: 8.5, RecurrentCount: 2},
			{SubjectID: "veh-betim-01", SubjectLabel: "XYZ9K88 · DAF XF 530", UnitName: "Betim", Category: "Elétrica / Iluminação", Breaches: 2, AvgDelayHours: 2.8, MTTRHours: 5.0, RecurrentCount: 2},
		},
		ServiceOrders: []ServiceOrderItem{
			{
				ID: "os-e2e", Code: "OS-2026-0841", VehicleID: "vehicle-e2e", VehiclePlate: "ABC1D23",
				UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Kind: "corrective", Category: "Freios", Step: "in_progress",
				Title: "Revisão completa de freio de serviço e válvula relé", WorkshopID: "sc-01", WorkshopName: "Oficina Central — Box 01",
				OdometerKM: 412880, EstimatedCost: 2170, ActualCost: 1980, SLAHours: 8, StartedAt: at(-3 * time.Hour),
				ChecklistID: "checklist-e2e", NCID: "nc-e2e", ExternalToken: "ext-os-0841-token", ChildrenCount: 1,
				ChatMessages: []ServiceOrderChatMessage{{ID: "m-1", Sender: "Oficina Central", Role: "Oficina", Text: "Cuíca desmontada. Reparo requisitado ao almoxarifado.", CreatedAt: at(-2 * time.Hour)}},
			},
			{
				ID: "os-child-01", Code: "OS-2026-0841-F1", ParentID: "os-e2e", VehicleID: "vehicle-e2e", VehiclePlate: "ABC1D23",
				UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Kind: "corrective", Category: "Elétrica", Step: "open",
				Title: "OS Filha: Chicote do sensor ABS eixo traseiro", WorkshopID: "sc-02", WorkshopName: "Diesel Norte — Box 03",
				OdometerKM: 412880, EstimatedCost: 640, SLAHours: 4, StartedAt: at(-90 * time.Minute),
				ExternalToken: "ext-os-0841f1-token", ChatMessages: []ServiceOrderChatMessage{},
			},
			{
				ID: "os-prev-01", Code: "OS-2026-0845", VehicleID: "vehicle-overdue", VehiclePlate: "OLD1D23",
				UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Kind: "preventive", Category: "Motor", Step: "waiting_parts",
				Title: "Revisão Preventiva 20.000 km — Plano Ouro Pesados", WorkshopID: "sc-01", WorkshopName: "Oficina Central — Box 01",
				OdometerKM: 398900, EstimatedCost: 1625, ActualCost: 1625, SLAHours: 6, StartedAt: at(-5 * time.Hour),
				ExternalToken: "ext-os-0845-token", ChatMessages: []ServiceOrderChatMessage{},
			},
		},
		ServiceCenters: []ServiceCenter{
			{ID: "sc-01", Name: "Oficina Central — Box 01", CNPJ: "14.289.102/0001-90", City: "São Bernardo do Campo", State: "SP", Lat: -23.6914, Lng: -46.5646, DistanceKM: 1.8, Rating: 4.9, Segments: []string{"Motor", "Freios", "Suspensão", "Preventiva"}, ActiveOrders: 4, CapacityBoxes: 6, Phone: "(11) 4122-9000", Homologated: true},
			{ID: "sc-02", Name: "Diesel Norte — Box 03", CNPJ: "28.901.443/0001-12", City: "Guarulhos", State: "SP", Lat: -23.4543, Lng: -46.5337, DistanceKM: 24.5, Rating: 4.7, Segments: []string{"Elétrica", "Injeção Eletrônica", "Arrefecimento"}, ActiveOrders: 2, CapacityBoxes: 4, Phone: "(11) 2408-3310", Homologated: true},
			{ID: "sc-03", Name: "Oficina Betim — Box 02", CNPJ: "33.119.874/0001-55", City: "Betim", State: "MG", Lat: -19.9678, Lng: -44.1983, DistanceKM: 4.2, Rating: 4.8, Segments: []string{"Borracharia", "Alinhamento", "Baú", "Cabine"}, ActiveOrders: 3, CapacityBoxes: 5, Phone: "(31) 3591-4400", Homologated: true},
			{ID: "sc-04", Name: "Parada Rápida — Box 04", CNPJ: "41.882.009/0001-08", City: "Porto Alegre", State: "RS", Lat: -30.0346, Lng: -51.2177, DistanceKM: 6.1, Rating: 4.6, Segments: []string{"Freios", "Direção", "Óleo e Filtros"}, ActiveOrders: 1, CapacityBoxes: 4, Phone: "(51) 3340-1200", Homologated: true},
		},
		Distributors: []Distributor{
			{ID: "diesel-norte", Name: "Diesel Norte Distribuidora", CNPJ: "11.440.998/0001-30", City: "São Paulo", State: "SP", Lat: -23.5201, Lng: -46.5912, DistanceKM: 12.4, Rating: 4.9, Categories: []string{"Freios", "Motor", "Filtros"}, LeadDays: 2, OnTimePct: 97.4, HomologatedSince: "2023"},
			{ID: "rodobens", Name: "Rodobens Comercial Pesados", CNPJ: "60.891.220/0001-71", City: "São Bernardo do Campo", State: "SP", Lat: -23.6811, Lng: -46.5502, DistanceKM: 3.1, Rating: 4.8, Categories: []string{"Suspensão", "Contra-golpe", "Cabine"}, LeadDays: 3, OnTimePct: 94.8, WarrantyOpen: 1, HomologatedSince: "2022"},
			{ID: "pneus-forte", Name: "Pneus Forte Atacado", CNPJ: "19.773.104/0001-88", City: "Betim", State: "MG", Lat: -19.9512, Lng: -44.1811, DistanceKM: 5.6, Rating: 4.9, Categories: []string{"Pneus", "Rodas", "Borracharia"}, LeadDays: 1, OnTimePct: 98.6, HomologatedSince: "2024"},
		},
		PreventivePlans: []PreventivePlan{
			{
				ID: "plan-pesados-20k", Name: "Plano Ouro Cavalos Mecânicos (Ciclo 10k/20k/40k/80k)", VehicleKind: "tractor",
				BrandModel: "Volvo FH / Scania R / DAF XF", IntervalKM: 10000, IntervalHours: 250, IntervalDays: 45,
				WarningKM: 1500, ActiveVehicles: 42, Enabled: true,
				SequenceSteps: []PreventiveSequenceStep{
					{Order: 1, Label: "Preventiva Nível 1 (10.000 km) — Lubrificação & Inspeção", Multiplier: 1, ChecklistTemplateName: "Preventiva 10k — Lubrificação", ItemsCount: 24},
					{Order: 2, Label: "Preventiva Nível 2 (20.000 km) — Óleo Motor + Filtros + Freios", Multiplier: 2, ChecklistTemplateName: "Preventiva 20k — Motor e Freios", ItemsCount: 42},
					{Order: 3, Label: "Preventiva Nível 3 (40.000 km) — Caixa, Diferencial & Secador APU", Multiplier: 4, ChecklistTemplateName: "Preventiva 40k — Transmissão", ItemsCount: 58},
					{Order: 4, Label: "Preventiva Nível 4 (80.000 km) — Revisão Geral & Regulagem de Válvulas", Multiplier: 8, ChecklistTemplateName: "Preventiva 80k — Completa", ItemsCount: 76},
				},
			},
			{
				ID: "plan-carretas-15k", Name: "Plano Implementos & Carretas Sider/Graneleiro", VehicleKind: "trailer",
				BrandModel: "Randon / Guerra / Facchini", IntervalKM: 15000, IntervalHours: 400, IntervalDays: 60,
				WarningKM: 2000, ActiveVehicles: 68, Enabled: true,
				SequenceSteps: []PreventiveSequenceStep{
					{Order: 1, Label: "Revisão Eixos, Rolamentos e Lonas (15.000 km)", Multiplier: 1, ChecklistTemplateName: "Preventiva Carreta 15k", ItemsCount: 30},
					{Order: 2, Label: "Revisão Pino Rei, Suspensão Pneumática e Freio ABS (30.000 km)", Multiplier: 2, ChecklistTemplateName: "Preventiva Carreta 30k", ItemsCount: 46},
				},
			},
		},
		Calculators: []PreventiveCalculator{
			{ID: "calc-01", Name: "Calculadora Horímetro & Odômetro Frota Pesada", PlanID: "plan-pesados-20k", PlanName: "Plano Ouro Cavalos Mecânicos (Ciclo 10k/20k/40k/80k)", TriggerMode: "hybrid", AutoOpenOS: true, Enabled: true, LastRunAt: at(-10 * time.Minute), EvaluatedVehicles: 42, TriggeredCount: 5},
			{ID: "calc-02", Name: "Calculadora Implementos Rodoviários", PlanID: "plan-carretas-15k", PlanName: "Plano Implementos & Carretas Sider/Graneleiro", TriggerMode: "odometer", AutoOpenOS: true, Enabled: true, LastRunAt: at(-30 * time.Minute), EvaluatedVehicles: 68, TriggeredCount: 3},
		},
		PreventiveRuler: []PreventiveStatusRow{
			{VehicleID: "vehicle-e2e", VehiclePlate: "ABC1D23", FleetNumber: "F-042", UnitName: "São Bernardo/SP", PlanName: "Plano Ouro Cavalos Mecânicos", CurrentKM: 412880, LastServiceKM: 392000, NextServiceKM: 412000, RemainingKM: -880, Status: "vencida", NextStepLabel: "Preventiva Nível 2 (20.000 km)"},
			{VehicleID: "vehicle-overdue", VehiclePlate: "OLD1D23", FleetNumber: "F-019", UnitName: "São Bernardo/SP", PlanName: "Plano Ouro Cavalos Mecânicos", CurrentKM: 398900, LastServiceKM: 380000, NextServiceKM: 400000, RemainingKM: 1100, Status: "proxima", NextStepLabel: "Preventiva Nível 4 (80.000 km)"},
			{VehicleID: "veh-betim-01", VehiclePlate: "XYZ9K88", FleetNumber: "F-108", UnitName: "Betim", PlanName: "Plano Ouro Cavalos Mecânicos", CurrentKM: 214300, LastServiceKM: 210000, NextServiceKM: 220000, RemainingKM: 5700, Status: "em_dia", NextStepLabel: "Preventiva Nível 1 (10.000 km)"},
			{VehicleID: "veh-betim-02", VehiclePlate: "QWE4R56", FleetNumber: "F-112", UnitName: "Betim", PlanName: "Plano Implementos & Carretas", CurrentKM: 150200, LastServiceKM: 135000, NextServiceKM: 150000, RemainingKM: -200, Status: "em_atraso", NextStepLabel: "Revisão Eixos e Lonas (15.000 km)"},
		},
		Parts: []PartCatalogItem{
			{ID: "contra-golpe", SKU: "CG-290-01", Name: "Kit contra-golpe quinta roda Jost", Category: "Contra-golpe", Brand: "Jost", UnitCost: 890, SLAHours: 4, SupplierName: "Rodobens Comercial", ABCCurve: "A", NCCategoryCode: "contra_golpe"},
			{ID: "borrachao", SKU: "BR-UN-14", Name: "Borrachão de para-lama reforçado", Category: "Borrachão", Brand: "Randon Parts", UnitCost: 145.9, SLAHours: 8, SupplierName: "Caminhão Peças BR", ABCCurve: "B", NCCategoryCode: "borrachao"},
			{ID: "freio", SKU: "FR-22-095", Name: "Kit freio de serviço e válvula relé Knorr", Category: "Freio de serviço", Brand: "Knorr-Bremse", UnitCost: 1280, SLAHours: 4, SupplierName: "Diesel Norte", ABCCurve: "A", NCCategoryCode: "freios"},
			{ID: "para-brisa", SKU: "PB-LAM-440", Name: "Para-brisa laminado verde degradê FH", Category: "Para-brisa", Brand: "Pilkington", UnitCost: 2190, SLAHours: 12, SupplierName: "Vidros Estrada", ABCCurve: "A", NCCategoryCode: "para_brisa"},
			{ID: "cabos", SKU: "CA-ACO-08", Name: "Jogo de cabos de aço 3/8 galvanizado", Category: "Cabos de aço", Brand: "Cimaf", UnitCost: 460, SLAHours: 8, SupplierName: "Implementos Sul", ABCCurve: "C", NCCategoryCode: "cabos_aco"},
			{ID: "pneus", SKU: "PN-29580-R225", Name: "Pneu 295/80 R22.5 Michelin X Multi Z", Category: "Pneus", Brand: "Michelin", UnitCost: 2380, SLAHours: 6, SupplierName: "Pneus Forte", ABCCurve: "A", NCCategoryCode: "pneus"},
			{ID: "oleo", SKU: "OL-10W40-KIT", Name: "Filtro + Óleo Motor 10W40 Sintético (40L)", Category: "Óleo", Brand: "Mobil Delvac", UnitCost: 735, SLAHours: 4, SupplierName: "Lubrificantes Centro", ABCCurve: "B", NCCategoryCode: "oleo"},
		},
		PartRequests: []PartRequestItem{
			{ID: "REQ-0001", Code: "REQ-0001", PartID: "freio", PartName: "Kit freio de serviço e válvula relé Knorr", PartSKU: "FR-22-095", VehicleID: "vehicle-e2e", VehiclePlate: "ABC1D23", UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Quantity: 1, UnitCost: 1280, TotalCost: 1280, Status: "pending", WorkOrderCode: "OS-2026-0841", CreatedAt: at(-time.Hour)},
			{ID: "REQ-0002", Code: "REQ-0002", PartID: "contra-golpe", PartName: "Kit contra-golpe quinta roda Jost", PartSKU: "CG-290-01", VehicleID: "vehicle-overdue", VehiclePlate: "OLD1D23", UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Quantity: 2, UnitCost: 890, TotalCost: 1780, Status: "approved", WorkOrderCode: "OS-2026-0842", CreatedAt: at(-2 * time.Hour)},
			{ID: "REQ-0003", Code: "REQ-0003", PartID: "pneus", PartName: "Pneu 295/80 R22.5 Michelin X Multi Z", PartSKU: "PN-29580-R225", VehicleID: "vehicle-e2e", VehiclePlate: "ABC1D23", UnitID: "unit-betim", UnitName: "Betim", Quantity: 4, UnitCost: 2380, TotalCost: 9520, Status: "received", WorkOrderCode: "OS-2026-0839", CreatedAt: at(-24 * time.Hour)},
		},
		StockItems: []StockInventoryItem{
			{ID: "stk-01", PartID: "contra-golpe", SKU: "CG-290-01", Name: "Kit contra-golpe quinta roda Jost", UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Aisle: "Rua A", Shelf: "Prat. 02", Bin: "Pos. 04", ABCCurve: "A", Balance: 18, Reserved: 2, Minimum: 12, ReorderPoint: 16, UnitCost: 890, QRCode: "KX-STK-CG29001-SBC", LabelPrintedAt: at(-24 * time.Hour)},
			{ID: "stk-02", PartID: "borrachao", SKU: "BR-UN-14", Name: "Borrachão de para-lama reforçado", UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Aisle: "Rua B", Shelf: "Prat. 01", Bin: "Pos. 09", ABCCurve: "B", Balance: 8, Reserved: 1, Minimum: 10, ReorderPoint: 14, UnitCost: 145.9, QRCode: "KX-STK-BRUN14-SBC"},
			{ID: "stk-03", PartID: "freio", SKU: "FR-22-095", Name: "Kit freio de serviço e válvula relé Knorr", UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Aisle: "Rua A", Shelf: "Prat. 01", Bin: "Pos. 01", ABCCurve: "A", Balance: 3, Reserved: 1, Minimum: 5, ReorderPoint: 8, UnitCost: 1280, QRCode: "KX-STK-FR22095-SBC"},
			{ID: "stk-04", PartID: "para-brisa", SKU: "PB-LAM-440", Name: "Para-brisa laminado verde degradê FH", UnitID: "unit-betim", UnitName: "Betim", Aisle: "Rua C", Shelf: "Prat. Vidros", Bin: "Box 02", ABCCurve: "A", Balance: 2, Reserved: 1, Minimum: 4, ReorderPoint: 6, UnitCost: 2190, QRCode: "KX-STK-PBLAM440-BTG"},
			{ID: "stk-05", PartID: "pneus", SKU: "PN-29580-R225", Name: "Pneu 295/80 R22.5 Michelin X Multi Z", UnitID: "unit-betim", UnitName: "Betim", Aisle: "Rua D", Shelf: "Porta-Pneus", Bin: "Lote 12", ABCCurve: "A", Balance: 12, Reserved: 4, Minimum: 8, ReorderPoint: 12, UnitCost: 2380, QRCode: "KX-STK-PN29580-BTG", LabelPrintedAt: at(-48 * time.Hour)},
			{ID: "stk-06", PartID: "oleo", SKU: "OL-10W40-KIT", Name: "Filtro + Óleo Motor 10W40 Sintético (40L)", UnitID: "unit-sbc", UnitName: "São Bernardo/SP", Aisle: "Rua B", Shelf: "Prat. 04", Bin: "Tambor 02", ABCCurve: "B", Balance: 30, Reserved: 3, Minimum: 20, ReorderPoint: 25, UnitCost: 735, QRCode: "KX-STK-OL10W40-SBC"},
		},
		StockMovements: []StockMovement{
			{ID: "mov-01", StockItemID: "stk-03", PartName: "Kit freio de serviço e válvula relé Knorr", SKU: "FR-22-095", UnitName: "São Bernardo/SP", Kind: "reserve", Stage: "separated", Quantity: 1, VehiclePlate: "ABC1D23", WorkOrderCode: "OS-2026-0841", ActorName: "Ricardo Almoxarife", OccurredAt: at(-time.Hour)},
			{ID: "mov-02", StockItemID: "stk-01", PartName: "Kit contra-golpe quinta roda Jost", SKU: "CG-290-01", UnitName: "São Bernardo/SP", Kind: "out", Stage: "applied", Quantity: 1, VehiclePlate: "OLD1D23", WorkOrderCode: "OS-2026-0842", ActorName: "Ricardo Almoxarife", OccurredAt: at(-2 * time.Hour)},
			{ID: "mov-03", StockItemID: "stk-05", PartName: "Pneu 295/80 R22.5 Michelin X Multi Z", SKU: "PN-29580-R225", UnitName: "Betim", Kind: "in", Stage: "applied", Quantity: 8, ActorName: "Recebimento NF-88412", OccurredAt: at(-24 * time.Hour)},
		},
	}
	seedSupplyAndOperations(state, at)
	return state
}

func seedSupplyAndOperations(state *TenantOpsState, at func(time.Duration) string) {
	state.Acquisitions = []AcquisitionOrder{
		{
			ID: "acq-01", Code: "ACQ-2026-019", Title: "Reposição Crítica Freios & Para-brisa Frota Pesada",
			UnitID: "unit-sbc", UnitName: "São Bernardo/SP", VehiclePlate: "ABC1D23", WorkOrderCode: "OS-2026-0841",
			Phase: "2_quoting", Priority: "critical_aog", CreatedAt: at(-4 * time.Hour), ExternalSupplierToken: "ext-quote-acq019-token",
			Items: []AcquisitionItem{
				{ID: "item-freio", PartID: "freio", SKU: "FR-22-095", Name: "Kit freio de serviço e válvula relé Knorr", Quantity: 4, ReferencePrice: 1280},
				{ID: "item-parabrisa", PartID: "para-brisa", SKU: "PB-LAM-440", Name: "Para-brisa laminado verde degradê FH", Quantity: 2, ReferencePrice: 2190},
				{ID: "item-contragolpe", PartID: "contra-golpe", SKU: "CG-290-01", Name: "Kit contra-golpe quinta roda Jost", Quantity: 3, ReferencePrice: 890},
			},
			Quotes: []AcquisitionQuoteCell{
				{SupplierID: "diesel-norte", SupplierName: "Diesel Norte", ItemID: "item-freio", UnitPrice: 1140, LeadDays: 1, BrandOffered: "Knorr-Bremse Original", InStock: true, Selected: true},
				{SupplierID: "rodobens", SupplierName: "Rodobens Comercial", ItemID: "item-freio", UnitPrice: 1265, LeadDays: 2, BrandOffered: "Knorr-Bremse", InStock: true},
				{SupplierID: "pneus-forte", SupplierName: "Pneus Forte", ItemID: "item-freio", UnitPrice: 1290, LeadDays: 1, BrandOffered: "Wabco Equivalente", InStock: true},
				{SupplierID: "diesel-norte", SupplierName: "Diesel Norte", ItemID: "item-parabrisa", UnitPrice: 2150, LeadDays: 3, BrandOffered: "Pilkington", InStock: true},
				{SupplierID: "rodobens", SupplierName: "Rodobens Comercial", ItemID: "item-parabrisa", UnitPrice: 1920, LeadDays: 2, BrandOffered: "Pilkington OEM", InStock: true, Selected: true},
				{SupplierID: "pneus-forte", SupplierName: "Pneus Forte", ItemID: "item-parabrisa", UnitPrice: 2090, LeadDays: 1, BrandOffered: "Fanavid", InStock: true},
				{SupplierID: "diesel-norte", SupplierName: "Diesel Norte", ItemID: "item-contragolpe", UnitPrice: 870, LeadDays: 2, BrandOffered: "Jost", InStock: true},
				{SupplierID: "rodobens", SupplierName: "Rodobens Comercial", ItemID: "item-contragolpe", UnitPrice: 795, LeadDays: 1, BrandOffered: "Jost Original", InStock: true, Selected: true},
				{SupplierID: "pneus-forte", SupplierName: "Pneus Forte", ItemID: "item-contragolpe", UnitPrice: 840, LeadDays: 1, BrandOffered: "Jost", InStock: true},
			},
			Chats: []AcquisitionChat{
				{ID: "ch-1", Channel: "supplier", Author: "Diesel Norte (Comercial)", Message: "Consigo manter R$ 1.140 no kit Knorr para faturamento hoje com entrega amanhã cedo em SBC.", CreatedAt: at(-2 * time.Hour)},
				{ID: "ch-2", Channel: "internal", Author: "Carlos Mendes (Oficina)", Message: "Confirmado que o código FR-22-095 serve nos dois FH 460 parados.", CreatedAt: at(-90 * time.Minute)},
				{ID: "ch-3", Channel: "approver", Author: "Diretoria Operações", Message: "Liberada compra fatiada (Best-Mix) entre Diesel Norte e Rodobens para maximizar economia.", CreatedAt: at(-30 * time.Minute)},
			},
		},
		{
			ID: "acq-02", Code: "ACQ-2026-018", Title: "Compra Programada Pneus 295/80 R22.5 — Lote Betim",
			UnitID: "unit-betim", UnitName: "Betim", Phase: "4_purchase_orders", Priority: "normal", CreatedAt: at(-48 * time.Hour),
			PurchaseOrderCode: "PO-2026-4410", NFNumber: "NF-88412", NFKey: "31261119773104000188550010000884121004928114", ExternalSupplierToken: "ext-quote-acq018-token",
			Items:  []AcquisitionItem{{ID: "item-pneu", PartID: "pneus", SKU: "PN-29580-R225", Name: "Pneu 295/80 R22.5 Michelin X Multi Z", Quantity: 8, ReferencePrice: 2380}},
			Quotes: []AcquisitionQuoteCell{{SupplierID: "pneus-forte", SupplierName: "Pneus Forte", ItemID: "item-pneu", UnitPrice: 2210, LeadDays: 1, BrandOffered: "Michelin X Multi Z", InStock: true, Selected: true}},
			Chats:  []AcquisitionChat{},
		},
	}
	state.Budgets = []BudgetApproval{
		{ID: "bdg-01", Code: "ORC-2026-0312", WorkOrderCode: "OS-2026-0841", VehiclePlate: "ABC1D23", WorkshopName: "Oficina Central — Box 01", TotalParts: 1480, TotalLabor: 500, TotalAmount: 1980, Status: "pending_approval", Requires2FA: true, ExternalToken: "ext-budget-0312-token", CreatedAt: at(-90 * time.Minute)},
		{ID: "bdg-02", Code: "ORC-2026-0311", WorkOrderCode: "OS-2026-0842", VehiclePlate: "OLD1D23", WorkshopName: "Oficina Central — Box 01", TotalParts: 1780, TotalLabor: 420, TotalAmount: 2200, Status: "approved", Requires2FA: true, ExternalToken: "ext-budget-0311-token", CreatedAt: at(-8 * time.Hour)},
	}
	state.Robots = []AutomationRobot{
		{
			ID: "rob-01", Name: "Bloqueio Imediato + OS + Alerta em NC Crítica de Freio/Direção",
			Description: "Dispara ao receber vistoria reprovada com item crítico, move card para Triagem, abre OS corretiva e notifica gestor por WhatsApp/E-mail.",
			Enabled:     true, TriggerSummary: "trigger:form-answered (Vistoria Pré-Viagem)", RunsCount: 142, LastRunAt: at(-5 * time.Minute), LastStatus: "success",
			Nodes: []RobotNode{
				{NodeKey: "n-1", NodeKind: "trigger", Type: "trigger:form-answered", Label: "Quando Vistoria Pré-Viagem é respondida", Config: map[string]any{"template_kind": "pre_trip"}, ParentKeys: []string{}, ChildrenKeys: []string{"n-2"}},
				{NodeKey: "n-2", NodeKind: "condition", Type: "condition:form-answer", Label: "Se severidade == Crítica E categoria IN [Freios, Direção]", Config: map[string]any{"operator": "in", "values": []string{"freios", "direcao"}, "severity": "critical"}, ParentKeys: []string{"n-1"}, ChildrenKeys: []string{"n-3", "n-4", "n-5"}},
				{NodeKey: "n-3", NodeKind: "action", Type: "action:update-field", Label: "Bloquear veículo no pátio (status = blocked)", Config: map[string]any{"field": "vehicle.status", "value": "blocked"}, ParentKeys: []string{"n-2"}, ChildrenKeys: []string{}},
				{NodeKey: "n-4", NodeKind: "action", Type: "action:move-card", Label: "Criar/Mover Card no Kanban para '1. Triagem / Abertas'", Config: map[string]any{"board_id": "board-manutencao", "column_id": "col-triagem"}, ParentKeys: []string{"n-2"}, ChildrenKeys: []string{}},
				{NodeKey: "n-5", NodeKind: "action", Type: "action:send-email", Label: "Disparar Template 'Alerta Bloqueio Crítico' com |client_view_url|", Config: map[string]any{"template_id": "tpl-bloqueio"}, ParentKeys: []string{"n-2"}, ChildrenKeys: []string{}},
			},
		},
		{
			ID: "rob-02", Name: "Gatilho Preventiva Automática + Cesta de Compras",
			Description: "Quando a calculadora preventiva detecta veículo a menos de 1.500 km da revisão, agenda OS preventiva e reserva kit no almoxarifado.",
			Enabled:     true, TriggerSummary: "trigger:preventive (Calculadora Frota Pesada)", RunsCount: 68, LastRunAt: at(-30 * time.Minute), LastStatus: "success",
			Nodes: []RobotNode{
				{NodeKey: "p-1", NodeKind: "trigger", Type: "trigger:preventive", Label: "Calculadora Preventiva atinge janela de atenção (1.500 km)", Config: map[string]any{"calculator_id": "calc-01"}, ParentKeys: []string{}, ChildrenKeys: []string{"p-2"}},
				{NodeKey: "p-2", NodeKind: "condition", Type: "condition:compare-fields", Label: "Se veículo não possui OS Preventiva aberta", Config: map[string]any{"field": "open_preventive_os", "operator": "eq", "value": 0}, ParentKeys: []string{"p-1"}, ChildrenKeys: []string{"p-3", "p-4"}},
				{NodeKey: "p-3", NodeKind: "action", Type: "action:schedule-formanswer", Label: "Gerar OS Preventiva e vincular Checklist do Plano", Config: map[string]any{"assign_workshop": "nearest_homologated"}, ParentKeys: []string{"p-2"}, ChildrenKeys: []string{}},
				{NodeKey: "p-4", NodeKind: "action", Type: "action:add-tag", Label: "Reservar Kit no Almoxarifado ou adicionar à Cesta de Compras", Config: map[string]any{"tag": "Preventiva Programada"}, ParentKeys: []string{"p-2"}, ChildrenKeys: []string{}},
			},
		},
	}
	state.Invoices = []FinancialInvoice{
		{ID: "inv-01", NFNumber: "000.088.412", NFSeries: "1", AccessKey: "31261119773104000188550010000884121004928114", SupplierName: "Pneus Forte Atacado", UnitName: "Betim", WorkOrderCode: "OS-2026-0839", BudgetCode: "ORC-2026-0304", AcquisitionCode: "ACQ-2026-018", OSAmount: 17680, BudgetAmount: 17680, NFAmount: 17680, MatchStatus: "matched", IssuedAt: at(-24 * time.Hour), DueAt: at(20 * 24 * time.Hour)},
		{ID: "inv-02", NFNumber: "000.142.901", NFSeries: "2", AccessKey: "35261114289102000190550020001429011008812390", SupplierName: "Oficina Central — Box 01", UnitName: "São Bernardo/SP", WorkOrderCode: "OS-2026-0841", BudgetCode: "ORC-2026-0312", OSAmount: 1980, BudgetAmount: 1980, NFAmount: 2190, DivergenceAmount: 210, MatchStatus: "divergent", IssuedAt: at(-4 * time.Hour), DueAt: at(14 * 24 * time.Hour)},
		{ID: "inv-03", NFNumber: "000.055.118", NFSeries: "1", AccessKey: "35261160891220000171550010000551181003341002", SupplierName: "Rodobens Comercial Pesados", UnitName: "São Bernardo/SP", WorkOrderCode: "OS-2026-0842", BudgetCode: "ORC-2026-0311", OSAmount: 2200, BudgetAmount: 2200, NFAmount: 2200, MatchStatus: "reconciled", IssuedAt: at(-48 * time.Hour), DueAt: at(10 * 24 * time.Hour)},
	}
	state.Drivers = []DriverRecord{
		{ID: "drv-01", Name: "João Batista Ferreira", CPFMasked: "***.418.920-**", CNHNumber: "04918273641", CNHCategory: "AE", CNHExpiresAt: "2028-04-15", UnitName: "São Bernardo/SP", Phone: "(11) 98812-4401", Status: "active", Score: 96, InspectionsCount: 184},
		{ID: "drv-02", Name: "Roberto Carlos Silveira", CPFMasked: "***.772.104-**", CNHNumber: "03829104912", CNHCategory: "AE", CNHExpiresAt: "2027-09-22", UnitName: "Betim", Phone: "(31) 99104-2280", Status: "active", Score: 92, InspectionsCount: 149},
		{ID: "drv-03", Name: "Antônio Marcos Souza", CPFMasked: "***.109.553-**", CNHNumber: "02918374650", CNHCategory: "E", CNHExpiresAt: "2026-11-18", UnitName: "São Bernardo/SP", Phone: "(11) 97411-8090", Status: "active", Score: 84, InspectionsCount: 112},
	}
	state.CustomFields = []CustomFieldDef{
		{ID: "cf-01", Code: "horimetro_motor", Label: "Horímetro do Motor (h)", Entity: "vehicle", GroupName: "Telemetria & Preventiva", FieldType: "NUMERIC", Required: true, Options: []string{}, AutoUpdatedByQuestion: "horimetro_atual"},
		{ID: "cf-02", Code: "fabricante_quinta_roda", Label: "Fabricante da Quinta Roda", Entity: "vehicle", GroupName: "Acoplamento & Implemento", FieldType: "SINGLE_CHOICE", Options: []string{"Jost", "Fontaine", "Maxion"}},
		{ID: "cf-03", Code: "numero_lacre_bau", Label: "Número do Lacre de Carga", Entity: "checklist", GroupName: "Segurança Patrimonial", FieldType: "TEXT", Required: true, Options: []string{}},
		{ID: "cf-04", Code: "custo_hora_box", Label: "Taxa Hora Técnica Homologada", Entity: "service_order", GroupName: "Custos de Oficina", FieldType: "CURRENCY", Required: true, Options: []string{}},
	}
	state.CommTemplates = []CommTemplate{
		{ID: "tpl-bloqueio", Name: "Alerta de Bloqueio Crítico de Veículo", Channel: "whatsapp", EventTrigger: "vehicle.blocked", Subject: "🚨 Bloqueio Preventivo — Placa {{vehicle_plate}}", BodyTemplate: "Veículo {{vehicle_plate}} bloqueado na unidade {{unit_name}} por NC crítica (#{{codeLabel}}#). Acesse a evidência: |client_view_url| ou OS: |document_url|", Variables: []string{"vehicle_plate", "unit_name", "codeLabel", "|client_view_url|", "|document_url|"}, UpdatedAt: at(-24 * time.Hour)},
		{ID: "tpl-cotacao", Name: "Convite de Cotação para Fornecedor Homologado", Channel: "email", EventTrigger: "acquisition.quoting", Subject: "Cotação Aberta {{acquisition_code}} — {{unit_name}}", BodyTemplate: "Olá {{supplier_name}}, responda à cotação {{acquisition_code}} sem necessidade de login pelo portal seguro: |form_web_url|", Variables: []string{"supplier_name", "acquisition_code", "unit_name", "|form_web_url|"}, UpdatedAt: at(-48 * time.Hour)},
		{ID: "tpl-orcamento-2fa", Name: "Aprovação Externa de Orçamento (Com 2FA)", Channel: "email", EventTrigger: "budget.pending_approval", Subject: "Aprovação de Orçamento {{budget_code}} — Veículo {{vehicle_plate}}", BodyTemplate: "Orçamento {{budget_code}} no valor de {{total_amount}} aguarda aprovação com token 2FA em: |client_view_url|", Variables: []string{"budget_code", "vehicle_plate", "total_amount", "|client_view_url|"}, UpdatedAt: at(-72 * time.Hour)},
	}
	state.Uploads = []BulkUploadJob{
		{ID: "up-01", Entity: "vehicles", Filename: "frota_transnorte_lote_nov2026.xlsx", TotalRows: 450, ProcessedRows: 450, Status: "completed", CreatedAt: at(-48 * time.Hour)},
		{ID: "up-02", Entity: "parts", Filename: "catalogo_pecas_curva_abc.csv", TotalRows: 1280, ProcessedRows: 1278, ErrorRows: 2, Status: "completed", CreatedAt: at(-24 * time.Hour)},
	}
	state.MLModels = []VisualAiModel{
		{ID: "ml-01", Name: "Detector de Desgaste de Sulco & Deformação de Pneus", Category: "Pneus", Version: "v3.4-onnx", PrecisionPct: 96.8, RecallPct: 94.2, InspectionsAnalyzed: 18420, AnomaliesDetected: 412, AutoBlockOnCritical: true, Status: "active"},
		{ID: "ml-02", Name: "Validador de Trinca em Para-brisa & Retrovisores", Category: "Para-brisa", Version: "v2.9-vision", PrecisionPct: 95.1, RecallPct: 92.7, InspectionsAnalyzed: 14200, AnomaliesDetected: 189, Status: "active"},
		{ID: "ml-03", Name: "Classificador de Vazamento de Óleo / Fluido Pneumático", Category: "Freio de serviço & Motor", Version: "v3.1-vision", PrecisionPct: 94.4, RecallPct: 91.8, InspectionsAnalyzed: 9850, AnomaliesDetected: 276, AutoBlockOnCritical: true, Status: "active"},
	}
}
