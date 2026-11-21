package ops

import (
	"context"
	"errors"

	"github.com/google/uuid"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
)

var (
	ErrNotFound   = errors.New("ops: registro não encontrado")
	ErrValidation = errors.New("ops: requisição inválida")
)

// KanbanColumn é uma coluna do quadro. SLAMinutes e WIPLimit só existem quando a empresa
// configurou a coluna (service_order_step_settings); sem configuração vêm nulos e o quadro
// não mostra meta nem vagas.
type KanbanColumn struct {
	ID         string `json:"id"`
	Title      string `json:"title"`
	Position   int    `json:"position"`
	Step       string `json:"step"`
	SLAMinutes *int   `json:"sla_minutes"`
	WIPLimit   *int   `json:"wip_limit"`
}

type KanbanComment struct {
	ID         string   `json:"id"`
	AuthorName string   `json:"author_name"`
	Body       string   `json:"body"`
	Mentions   []string `json:"mentions"`
	CreatedAt  string   `json:"created_at"`
}

// KanbanCard é a projeção de uma O.S. (ou de uma não conformidade sem O.S.) no quadro.
// Criticality vem da O.S. (nulo = sem criticidade; cartão de NC não tem). SLADueAt só existe
// quando há O.S. (cartão de NC sem O.S. não tem prazo). AssigneeName é o responsável real.
type KanbanCard struct {
	ID                string          `json:"id"`
	BoardID           string          `json:"board_id"`
	ColumnID          string          `json:"column_id"`
	VehicleID         string          `json:"vehicle_id"`
	VehiclePlate      string          `json:"vehicle_plate"`
	UnitID            string          `json:"unit_id"`
	UnitName          string          `json:"unit_name"`
	Title             string          `json:"title"`
	Description       string          `json:"description"`
	Criticality       *string         `json:"criticality"`
	SLADueAt          string          `json:"sla_due_at,omitempty"`
	SLABreached       bool            `json:"sla_breached"`
	Tags              []string        `json:"tags"`
	AssigneeName      string          `json:"assignee_name"`
	ExecutorName      string          `json:"executor_name,omitempty"`
	Kind              string          `json:"kind,omitempty"`
	WorkshopName      string          `json:"workshop_name,omitempty"`
	SOS               bool            `json:"sos"`
	Cancelled         bool            `json:"cancelled"`
	Origin            string          `json:"origin,omitempty"`
	AppointmentsOpen  int             `json:"appointments_open"`
	AppointmentsTotal int             `json:"appointments_total"`
	WorkOrderID       string          `json:"work_order_id,omitempty"`
	NCID              string          `json:"nc_id,omitempty"`
	Comments          []KanbanComment `json:"comments"`
	EnteredStageAt    string          `json:"entered_stage_at"`
	CreatedAt         string          `json:"created_at"`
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

// OffenderMetric: NonconformityCount é o número de não conformidades do ativo (o campo antigo
// "breaches" se chamava como se contasse estouros de prazo).
type OffenderMetric struct {
	SubjectID          string  `json:"subject_id"`
	SubjectLabel       string  `json:"subject_label"`
	UnitName           string  `json:"unit_name"`
	Category           string  `json:"category"`
	NonconformityCount int     `json:"nonconformity_count"`
	AvgDelayHours      float64 `json:"avg_delay_hours"`
	MTTRHours          float64 `json:"mttr_hours"`
	RecurrentCount     int     `json:"recurrent_count"`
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
	ChildrenCount int                       `json:"children_count"`
	ChatMessages  []ServiceOrderChatMessage `json:"chat_messages"`

	// O.S. de verdade (migration 0040). Criticality e Complexity nulos = sem classificação.
	Criticality     *string `json:"criticality"`
	Complexity      *string `json:"complexity"`
	Origin          string  `json:"origin"`
	ResponsibleID   string  `json:"responsible_id,omitempty"`
	ResponsibleName string  `json:"responsible_name,omitempty"`
	ExecutorID      string  `json:"executor_id,omitempty"`
	ExecutorName    string  `json:"executor_name,omitempty"`
	SOS             bool    `json:"sos"`
	Note            string  `json:"note,omitempty"`
	CreatedBy       string  `json:"created_by,omitempty"`
	CreatedAt       string  `json:"created_at,omitempty"`
	CancelledAt     string  `json:"cancelled_at,omitempty"`
	CancelledBy     string  `json:"cancelled_by,omitempty"`
	CancelReason    string  `json:"cancel_reason,omitempty"`
	PendingLinkTo   string  `json:"pending_link_to,omitempty"`
	MergedIntoID    string  `json:"merged_into_id,omitempty"`
	// Categories: categorias distintas dos apontamentos (a da O.S. se não houver apontamento).
	Categories []string `json:"categories"`
	// AppointmentCounts: quantidade por situação (todas as seis chaves sempre presentes);
	// AppointmentsOpen = não resolvido + em progresso + aguardando validação;
	// AppointmentsTotal = todos menos os arquivados.
	AppointmentCounts map[string]int `json:"appointment_counts"`
	AppointmentsOpen  int            `json:"appointments_open"`
	AppointmentsTotal int            `json:"appointments_total"`

	enteredStageAt string // quando entrou na etapa atual (histórico); só o quadro usa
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
	VehicleID             string                 `json:"vehicle_id,omitempty"`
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
	AcquisitionID string `json:"acquisition_id"`
	// ReferenceTotal é a cesta inteira; QuotedReferenceTotal é só a parte que
	// recebeu proposta — a economia é calculada sobre esta, senão item sem
	// cotação viraria "economia". ItemCount/QuotedItemCount expõem a cobertura.
	ReferenceTotal       float64               `json:"reference_total"`
	QuotedReferenceTotal float64               `json:"quoted_reference_total"`
	ItemCount            int                   `json:"item_count"`
	QuotedItemCount      int                   `json:"quoted_item_count"`
	LowestPriceMix       BestMixPrice          `json:"lowest_price_mix"`
	FastestDeliveryMix   BestMixDelivery       `json:"fastest_delivery_mix"`
	SingleSupplierBest   BestMixSingleSupplier `json:"single_supplier_best"`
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
	TriggerType    string      `json:"trigger_type"`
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
	UnitID           string  `json:"unit_id,omitempty"`
	ServiceOrderID   string  `json:"service_order_id,omitempty"`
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
	// Ficha do condutor (migração 0110). O RG só volta mascarado.
	Email             string `json:"email"`
	Whatsapp          string `json:"whatsapp"`
	RGMasked          string `json:"rg_masked"`
	Address           string `json:"address"`
	AddressComplement string `json:"address_complement"`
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
	Provider            string  `json:"provider"`
	NCCategoryID        string  `json:"nc_category_id,omitempty"`
	NCCategoryLabel     string  `json:"nc_category_label,omitempty"`
	LastRunAt           string  `json:"last_run_at,omitempty"`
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

type EmailSender interface {
	Send(ctx context.Context, to, subject, html string) error
}

type Service struct {
	pools           *kxdb.Pools
	fieldKey        []byte
	fieldKeyVersion string
	email           EmailSender
	photos          PhotoFetcher
	policy          access.Reader
	workshop        WorkshopDeps       // e-mail e armazenamento do fluxo da oficina (workshop_core.go)
	sessions        SessionInvalidator // derruba sessões web e refresh tokens ao anonimizar usuário
}

// SetPolicy injeta o leitor da política da Central de controle (chaves ia.abrir_nc
// e auto.robos aplicadas nos serviços). Opcional: sem ele tudo fica ligado.
func (s *Service) SetPolicy(r access.Reader) { s.policy = r }

// keyEnabled lê a chave na política do tenant do escopo.
func (s *Service) keyEnabled(ctx context.Context, tenantID uuid.UUID, key string) (bool, error) {
	return access.Enabled(ctx, s.policy, tenantID, key)
}

// SetPhotoFetcher injeta o leitor de objetos do storage (S3/R2) usado pela IA
// Visual para ler os bytes reais das fotos. Opcional: sem ele, a análise de
// visão responde com erro claro em vez de inventar resultado.
func (s *Service) SetPhotoFetcher(f PhotoFetcher) { s.photos = f }

func NewService(pools *kxdb.Pools, fieldKey []byte, fieldKeyVersion string, email EmailSender) *Service {
	if fieldKeyVersion == "" {
		fieldKeyVersion = auth.FieldKeyVersion
	}
	return &Service{
		pools:           pools,
		fieldKey:        fieldKey,
		fieldKeyVersion: fieldKeyVersion,
		email:           email,
	}
}

func ComputeBestMix(acq AcquisitionOrder) BestMixResult {
	result := BestMixResult{AcquisitionID: acq.ID}
	result.LowestPriceMix.Allocations = make([]BestMixAllocation, 0, len(acq.Items))
	result.FastestDeliveryMix.Allocations = make([]BestMixAllocation, 0, len(acq.Items))

	result.ItemCount = len(acq.Items)
	for _, item := range acq.Items {
		itemReference := item.ReferencePrice * float64(item.Quantity)
		result.ReferenceTotal += itemReference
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
			// Só o que foi efetivamente cotado entra na base de comparação da
			// economia: item sem proposta não é economia, é item sem proposta.
			result.QuotedReferenceTotal += itemReference
			result.QuotedItemCount++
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

	result.LowestPriceMix.Savings = savings(result.QuotedReferenceTotal, result.LowestPriceMix.Total)
	if result.QuotedReferenceTotal > 0 {
		result.LowestPriceMix.SavingsPct = result.LowestPriceMix.Savings / result.QuotedReferenceTotal * 100
	}
	result.FastestDeliveryMix.Savings = savings(result.QuotedReferenceTotal, result.FastestDeliveryMix.Total)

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
