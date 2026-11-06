import { API_URL, getActiveTenant, getCsrfToken } from "./api";

export interface KanbanColumn {
  id: string;
  title: string;
  position: number;
  sla_hours: number;
  wip_limit?: number;
}

export interface KanbanTask {
  id: string;
  title: string;
  done: boolean;
}

export interface KanbanComment {
  id: string;
  author_name: string;
  body: string;
  mentions: string[];
  created_at: string;
}

export interface KanbanCard {
  id: string;
  board_id: string;
  column_id: string;
  vehicle_id: string;
  vehicle_plate: string;
  unit_id: string;
  unit_name: string;
  title: string;
  description: string;
  priority: "low" | "medium" | "high" | "critical";
  sla_due_at: string;
  sla_breached: boolean;
  tags: string[];
  assignee_name: string;
  work_order_id?: string;
  nc_id?: string;
  tasks: KanbanTask[];
  comments: KanbanComment[];
  entered_stage_at: string;
  created_at: string;
}

export interface KanbanBoard {
  id: string;
  tenant_id: string;
  name: string;
  description: string;
  kind: "maintenance" | "inspection" | "logistics" | "stock";
  columns: KanbanColumn[];
  cards: KanbanCard[];
}

export interface OffenderMetric {
  subject_id: string;
  subject_label: string;
  unit_name: string;
  category: string;
  breaches: number;
  avg_delay_hours: number;
  mttr_hours: number;
  recurrent_count: number;
}

export interface ServiceOrderItem {
  id: string;
  code: string;
  parent_id?: string;
  vehicle_id: string;
  vehicle_plate: string;
  unit_id: string;
  unit_name: string;
  kind: "corrective" | "preventive";
  category: string;
  step: "open" | "in_progress" | "waiting_parts" | "waiting_approval" | "completed";
  title: string;
  workshop_id: string;
  workshop_name: string;
  odometer_km: number;
  estimated_cost: number;
  actual_cost: number;
  sla_hours: number;
  started_at: string;
  completed_at?: string;
  checklist_id?: string;
  nc_id?: string;
  external_token?: string;
  children_count: number;
  chat_messages: { id: string; sender: string; role: string; text: string; created_at: string }[];
}

export interface ServiceCenter {
  id: string;
  name: string;
  cnpj: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  distance_km: number;
  rating: number;
  segments: string[];
  active_orders: number;
  capacity_boxes: number;
  phone: string;
  homologated: boolean;
}

export interface Distributor {
  id: string;
  name: string;
  cnpj: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  distance_km: number;
  rating: number;
  categories: string[];
  lead_days: number;
  on_time_pct: number;
  warranty_open: number;
  homologated_since: string;
}

export interface PreventivePlan {
  id: string;
  name: string;
  vehicle_kind: "tractor" | "trailer" | "light";
  brand_model: string;
  interval_km: number;
  interval_hours: number;
  interval_days: number;
  warning_km: number;
  sequence_steps: { order: number; label: string; multiplier: number; checklist_template_name: string; items_count: number }[];
  active_vehicles: number;
  enabled: boolean;
}

export interface PreventiveCalculator {
  id: string;
  name: string;
  plan_id: string;
  plan_name: string;
  trigger_mode: "odometer" | "hour_meter" | "calendar" | "hybrid";
  auto_open_os: boolean;
  enabled: boolean;
  last_run_at: string;
  evaluated_vehicles: number;
  triggered_count: number;
}

export interface PreventiveStatusRow {
  vehicle_id: string;
  vehicle_plate: string;
  fleet_number: string;
  unit_name: string;
  plan_name: string;
  current_km: number;
  last_service_km: number;
  next_service_km: number;
  remaining_km: number;
  status: "em_dia" | "proxima" | "em_atraso" | "vencida";
  next_step_label: string;
}

export interface PartCatalogItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  brand: string;
  unit_cost: number;
  sla_hours: number;
  supplier_name: string;
  abc_curve: "A" | "B" | "C";
  nc_category_code: string;
}

export interface PartRequestItem {
  id: string;
  code: string;
  part_id: string;
  part_name: string;
  part_sku: string;
  vehicle_id: string;
  vehicle_plate: string;
  unit_id: string;
  unit_name: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  status: "pending" | "approved" | "received" | "rejected";
  work_order_code?: string;
  created_at: string;
}

export interface StockInventoryItem {
  id: string;
  part_id: string;
  sku: string;
  name: string;
  unit_id: string;
  unit_name: string;
  aisle: string;
  shelf: string;
  bin: string;
  abc_curve: "A" | "B" | "C";
  balance: number;
  reserved: number;
  minimum: number;
  reorder_point: number;
  unit_cost: number;
  qr_code: string;
  label_printed_at?: string;
}

export interface StockMovement {
  id: string;
  stock_item_id: string;
  part_name: string;
  sku: string;
  unit_name: string;
  kind: "in" | "out" | "reserve" | "transfer" | "adjust";
  stage: "requested" | "separated" | "dispatched" | "applied";
  quantity: number;
  vehicle_plate?: string;
  work_order_code?: string;
  actor_name: string;
  occurred_at: string;
}

export interface AcquisitionQuoteCell {
  supplier_id: string;
  supplier_name: string;
  item_id: string;
  unit_price: number;
  lead_days: number;
  brand_offered: string;
  in_stock: boolean;
  selected?: boolean;
}

export interface AcquisitionOrder {
  id: string;
  code: string;
  title: string;
  unit_id: string;
  unit_name: string;
  vehicle_plate?: string;
  work_order_code?: string;
  phase: "1_regulation" | "2_quoting" | "3_technical_approval" | "4_purchase_orders" | "5_completed";
  priority: "normal" | "urgent" | "critical_aog";
  created_at: string;
  items: { id: string; part_id: string; sku: string; name: string; quantity: number; reference_price: number }[];
  quotes: AcquisitionQuoteCell[];
  chats: { id: string; channel: "supplier" | "internal" | "approver"; author: string; message: string; created_at: string }[];
  purchase_order_code?: string;
  nf_number?: string;
  nf_key?: string;
  external_supplier_token: string;
}

export interface BestMixAllocation {
  item_id: string;
  item_name: string;
  quantity: number;
  supplier_id: string;
  supplier_name: string;
  unit_price: number;
  total_price: number;
  lead_days: number;
}

export interface BestMixResult {
  acquisition_id: string;
  reference_total: number;
  lowest_price_mix: { total: number; max_lead_days: number; savings: number; savings_pct: number; allocations: BestMixAllocation[] };
  fastest_delivery_mix: { total: number; max_lead_days: number; savings: number; allocations: BestMixAllocation[] };
  single_supplier_best: { supplier_id: string; supplier_name: string; total: number; max_lead_days: number };
}

export interface BudgetApproval {
  id: string;
  code: string;
  work_order_code: string;
  vehicle_plate: string;
  workshop_name: string;
  total_parts: number;
  total_labor: number;
  total_amount: number;
  status: "pending_approval" | "approved" | "contested" | "rejected";
  requires_2fa: boolean;
  external_token: string;
  created_at: string;
}

export interface RobotNode {
  node_key: string;
  node_kind: "trigger" | "condition" | "action";
  type: string;
  label: string;
  config: Record<string, unknown>;
  parent_keys: string[];
  children_keys: string[];
}

export interface AutomationRobot {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  trigger_summary: string;
  runs_count: number;
  last_run_at: string;
  last_status: "success" | "skipped" | "failed";
  nodes: RobotNode[];
}

export interface FinancialInvoice {
  id: string;
  nf_number: string;
  nf_series: string;
  access_key: string;
  supplier_name: string;
  unit_name: string;
  work_order_code: string;
  budget_code: string;
  acquisition_code?: string;
  os_amount: number;
  budget_amount: number;
  nf_amount: number;
  divergence_amount: number;
  match_status: "matched" | "divergent" | "pending_nf" | "reconciled";
  issued_at: string;
  due_at: string;
}

export interface DriverRecord {
  id: string;
  name: string;
  cpf_masked: string;
  cnh_number: string;
  cnh_category: string;
  cnh_expires_at: string;
  unit_name: string;
  phone: string;
  status: "active" | "vacation" | "blocked";
  score: number;
  inspections_count: number;
}

export interface CustomFieldDef {
  id: string;
  code: string;
  label: string;
  entity: "vehicle" | "checklist" | "service_order" | "driver";
  group_name: string;
  field_type: "TEXT" | "NUMERIC" | "DECIMAL" | "CURRENCY" | "DATETIME" | "SINGLE_CHOICE" | "MULTIPLE_CHOICE" | "BOOLEAN";
  required: boolean;
  options: string[];
  auto_updated_by_question?: string;
}

export interface CommTemplate {
  id: string;
  name: string;
  channel: "email" | "whatsapp" | "push" | "webhook";
  event_trigger: string;
  subject: string;
  body_template: string;
  variables: string[];
  updated_at: string;
}

export interface BulkUploadJob {
  id: string;
  entity: "vehicles" | "drivers" | "parts" | "stock" | "preventive_plans";
  filename: string;
  total_rows: number;
  processed_rows: number;
  error_rows: number;
  status: "completed" | "processing" | "failed";
  created_at: string;
}

export interface VisualAiModel {
  id: string;
  name: string;
  category: string;
  version: string;
  precision_pct: number;
  recall_pct: number;
  inspections_analyzed: number;
  anomalies_detected: number;
  auto_block_on_critical: boolean;
  status: "active" | "training";
}

export interface OperationAnswerFilter {
  field: string;
  operator: "eq" | "neq" | "contains" | "gt" | "gte" | "lt" | "lte" | "between" | "in" | "is_nok";
  value: string;
}

export interface ExternalPortalPayload {
  token: string;
  scope: "checklist_open" | "os_external" | "quote_supplier" | "budget_approval_2fa" | "timeline_preview";
  tenant_name: string;
  title: string;
  subtitle: string;
  status: string;
  expires_at: string;
  requires_2fa: boolean;
  data: Record<string, unknown>;
}

const fallbackStore = {
  boards: [
    {
      id: "board-manutencao",
      tenant_id: "tenant-transnorte",
      name: "Gestão Diária & Manutenção Pátio",
      description: "Fluxo operacional em tempo real com SLA por etapa, tarefas e gatilhos de OS.",
      kind: "maintenance",
      columns: [
        { id: "col-triagem", title: "1. Triagem / Abertas", position: 1, sla_hours: 2, wip_limit: 15 },
        { id: "col-box", title: "2. Em Box / Execução", position: 2, sla_hours: 8, wip_limit: 10 },
        { id: "col-pecas", title: "3. Aguardando Peças / Cotação", position: 3, sla_hours: 12, wip_limit: 8 },
        { id: "col-qualidade", title: "4. Teste & Liberação", position: 4, sla_hours: 2, wip_limit: 10 },
        { id: "col-concluido", title: "5. Liberado para Escala", position: 5, sla_hours: 0 },
      ],
      cards: [
        {
          id: "card-01",
          board_id: "board-manutencao",
          column_id: "col-triagem",
          vehicle_id: "vehicle-e2e",
          vehicle_plate: "ABC1D23",
          unit_id: "unit-sbc",
          unit_name: "São Bernardo/SP",
          title: "Freio de serviço com pedal baixo e vazamento na cuíca traseira",
          description: "Detectado na Vistoria Pré-Viagem. Veículo bloqueado automaticamente no pátio.",
          priority: "critical",
          sla_due_at: new Date(Date.now() - 3600_000).toISOString(),
          sla_breached: true,
          tags: ["Freios", "Bloqueio Crítico", "Segurança"],
          assignee_name: "Carlos Mendes (Líder Oficina)",
          work_order_id: "OS-2026-0841",
          nc_id: "nc-e2e",
          tasks: [
            { id: "t-1", title: "Isolar conjunto pneumático e medir pressão da linha", done: true },
            { id: "t-2", title: "Substituir kit reparo da válvula relé e cuíca 30x30", done: false },
            { id: "t-3", title: "Anexar foto do manômetro após teste de estanqueidade", done: false },
          ],
          comments: [
            { id: "c-1", author_name: "Washington Operações", body: "@carlos.mendes priorizar este cavalo para a rota sul das 18h.", mentions: ["carlos.mendes"], created_at: new Date(Date.now() - 5400_000).toISOString() },
          ],
          entered_stage_at: new Date(Date.now() - 10800_000).toISOString(),
          created_at: new Date(Date.now() - 10800_000).toISOString(),
        },
        {
          id: "card-02",
          board_id: "board-manutencao",
          column_id: "col-box",
          vehicle_id: "vehicle-overdue",
          vehicle_plate: "OLD1D23",
          unit_id: "unit-sbc",
          unit_name: "São Bernardo/SP",
          title: "Substituição de kit contra-golpe e revisão de quinta roda",
          description: "Folga excessiva identificada na inspeção de acoplamento.",
          priority: "high",
          sla_due_at: new Date(Date.now() + 7200_000).toISOString(),
          sla_breached: false,
          tags: ["Contra-golpe", "Acoplamento"],
          assignee_name: "Marcos Ribeiro",
          work_order_id: "OS-2026-0842",
          tasks: [
            { id: "t-4", title: "Desmontar castanha e pino rei", done: true },
            { id: "t-5", title: "Aplicar kit contra-golpe CG-290-01 do almoxarifado", done: true },
            { id: "t-6", title: "Calibrar torque com torquímetro", done: false },
          ],
          comments: [],
          entered_stage_at: new Date(Date.now() - 7200_000).toISOString(),
          created_at: new Date(Date.now() - 14400_000).toISOString(),
        },
        {
          id: "card-03",
          board_id: "board-manutencao",
          column_id: "col-pecas",
          vehicle_id: "vehicle-e2e",
          vehicle_plate: "XYZ9K88",
          unit_id: "unit-betim",
          unit_name: "Betim",
          title: "Troca de para-brisa laminado trincado por impacto de brita",
          description: "Aguardando aprovação técnica da Cotação ACQ-2026-019.",
          priority: "medium",
          sla_due_at: new Date(Date.now() + 14400_000).toISOString(),
          sla_breached: false,
          tags: ["Cabine", "Para-brisa", "Cotação"],
          assignee_name: "Fernanda Costa",
          work_order_id: "OS-2026-0843",
          tasks: [
            { id: "t-7", title: "Solicitar cotação em 3 distribuidores", done: true },
            { id: "t-8", title: "Aprovar Best-Mix e emitir pedido", done: false },
          ],
          comments: [],
          entered_stage_at: new Date(Date.now() - 3600_000).toISOString(),
          created_at: new Date(Date.now() - 18000_000).toISOString(),
        },
      ],
    },
  ] as KanbanBoard[],
  offenders: [
    { subject_id: "vehicle-e2e", subject_label: "ABC1D23 · Volvo FH 460", unit_name: "São Bernardo/SP", category: "Freio de serviço", breaches: 4, avg_delay_hours: 6.4, mttr_hours: 11.2, recurrent_count: 3 },
    { subject_id: "vehicle-overdue", subject_label: "OLD1D23 · Scania R450", unit_name: "São Bernardo/SP", category: "Contra-golpe", breaches: 3, avg_delay_hours: 4.1, mttr_hours: 8.5, recurrent_count: 2 },
    { subject_id: "veh-betim-01", subject_label: "XYZ9K88 · DAF XF 530", unit_name: "Betim", category: "Elétrica / Iluminação", breaches: 2, avg_delay_hours: 2.8, mttr_hours: 5.0, recurrent_count: 2 },
  ] as OffenderMetric[],
  serviceOrders: [
    {
      id: "os-e2e",
      code: "OS-2026-0841",
      vehicle_id: "vehicle-e2e",
      vehicle_plate: "ABC1D23",
      unit_id: "unit-sbc",
      unit_name: "São Bernardo/SP",
      kind: "corrective",
      category: "Freios",
      step: "in_progress",
      title: "Revisão completa de freio de serviço e válvula relé",
      workshop_id: "sc-01",
      workshop_name: "Oficina Central — Box 01",
      odometer_km: 412880,
      estimated_cost: 2170,
      actual_cost: 1980,
      sla_hours: 8,
      started_at: new Date(Date.now() - 10800_000).toISOString(),
      checklist_id: "checklist-e2e",
      nc_id: "nc-e2e",
      external_token: "ext-os-0841-token",
      children_count: 1,
      chat_messages: [
        { id: "m-1", sender: "Oficina Central", role: "Oficina", text: "Cuíca desmontada. Reparo requisitado ao almoxarifado.", created_at: new Date(Date.now() - 7200_000).toISOString() },
      ],
    },
    {
      id: "os-child-01",
      code: "OS-2026-0841-F1",
      parent_id: "os-e2e",
      vehicle_id: "vehicle-e2e",
      vehicle_plate: "ABC1D23",
      unit_id: "unit-sbc",
      unit_name: "São Bernardo/SP",
      kind: "corrective",
      category: "Elétrica",
      step: "open",
      title: "OS Filha: Chicote do sensor ABS eixo traseiro",
      workshop_id: "sc-02",
      workshop_name: "Diesel Norte — Box 03",
      odometer_km: 412880,
      estimated_cost: 640,
      actual_cost: 0,
      sla_hours: 4,
      started_at: new Date(Date.now() - 5400_000).toISOString(),
      external_token: "ext-os-0841f1-token",
      children_count: 0,
      chat_messages: [],
    },
    {
      id: "os-prev-01",
      code: "OS-2026-0845",
      vehicle_id: "vehicle-overdue",
      vehicle_plate: "OLD1D23",
      unit_id: "unit-sbc",
      unit_name: "São Bernardo/SP",
      kind: "preventive",
      category: "Motor",
      step: "waiting_parts",
      title: "Revisão Preventiva 20.000 km — Plano Ouro Pesados",
      workshop_id: "sc-01",
      workshop_name: "Oficina Central — Box 01",
      odometer_km: 398900,
      estimated_cost: 1625,
      actual_cost: 1625,
      sla_hours: 6,
      started_at: new Date(Date.now() - 18000_000).toISOString(),
      external_token: "ext-os-0845-token",
      children_count: 0,
      chat_messages: [],
    },
  ] as ServiceOrderItem[],
  serviceCenters: [
    { id: "sc-01", name: "Oficina Central — Box 01", cnpj: "14.289.102/0001-90", city: "São Bernardo do Campo", state: "SP", lat: -23.6914, lng: -46.5646, distance_km: 1.8, rating: 4.9, segments: ["Motor", "Freios", "Suspensão", "Preventiva"], active_orders: 4, capacity_boxes: 6, phone: "(11) 4122-9000", homologated: true },
    { id: "sc-02", name: "Diesel Norte — Box 03", cnpj: "28.901.443/0001-12", city: "Guarulhos", state: "SP", lat: -23.4543, lng: -46.5337, distance_km: 24.5, rating: 4.7, segments: ["Elétrica", "Injeção Eletrônica", "Arrefecimento"], active_orders: 2, capacity_boxes: 4, phone: "(11) 2408-3310", homologated: true },
    { id: "sc-03", name: "Oficina Betim — Box 02", cnpj: "33.119.874/0001-55", city: "Betim", state: "MG", lat: -19.9678, lng: -44.1983, distance_km: 4.2, rating: 4.8, segments: ["Borracharia", "Alinhamento", "Baú", "Cabine"], active_orders: 3, capacity_boxes: 5, phone: "(31) 3591-4400", homologated: true },
    { id: "sc-04", name: "Parada Rápida — Box 04", cnpj: "41.882.009/0001-08", city: "Porto Alegre", state: "RS", lat: -30.0346, lng: -51.2177, distance_km: 6.1, rating: 4.6, segments: ["Freios", "Direção", "Óleo e Filtros"], active_orders: 1, capacity_boxes: 4, phone: "(51) 3340-1200", homologated: true },
  ] as ServiceCenter[],
  distributors: [
    { id: "diesel-norte", name: "Diesel Norte Distribuidora", cnpj: "11.440.998/0001-30", city: "São Paulo", state: "SP", lat: -23.5201, lng: -46.5912, distance_km: 12.4, rating: 4.9, categories: ["Freios", "Motor", "Filtros"], lead_days: 2, on_time_pct: 97.4, warranty_open: 0, homologated_since: "2023" },
    { id: "rodobens", name: "Rodobens Comercial Pesados", cnpj: "60.891.220/0001-71", city: "São Bernardo do Campo", state: "SP", lat: -23.6811, lng: -46.5502, distance_km: 3.1, rating: 4.8, categories: ["Suspensão", "Contra-golpe", "Cabine"], lead_days: 3, on_time_pct: 94.8, warranty_open: 1, homologated_since: "2022" },
    { id: "pneus-forte", name: "Pneus Forte Atacado", cnpj: "19.773.104/0001-88", city: "Betim", state: "MG", lat: -19.9512, lng: -44.1811, distance_km: 5.6, rating: 4.9, categories: ["Pneus", "Rodas", "Borracharia"], lead_days: 1, on_time_pct: 98.6, warranty_open: 0, homologated_since: "2024" },
  ] as Distributor[],
  preventivePlans: [
    {
      id: "plan-pesados-20k",
      name: "Plano Ouro Cavalos Mecânicos (Ciclo 10k/20k/40k/80k)",
      vehicle_kind: "tractor",
      brand_model: "Volvo FH / Scania R / DAF XF",
      interval_km: 10000,
      interval_hours: 250,
      interval_days: 45,
      warning_km: 1500,
      active_vehicles: 42,
      enabled: true,
      sequence_steps: [
        { order: 1, label: "Preventiva Nível 1 (10.000 km) — Lubrificação & Inspeção", multiplier: 1, checklist_template_name: "Preventiva 10k — Lubrificação", items_count: 24 },
        { order: 2, label: "Preventiva Nível 2 (20.000 km) — Óleo Motor + Filtros + Freios", multiplier: 2, checklist_template_name: "Preventiva 20k — Motor e Freios", items_count: 42 },
        { order: 3, label: "Preventiva Nível 3 (40.000 km) — Caixa, Diferencial & Secador APU", multiplier: 4, checklist_template_name: "Preventiva 40k — Transmissão", items_count: 58 },
        { order: 4, label: "Preventiva Nível 4 (80.000 km) — Revisão Geral & Regulagem de Válvulas", multiplier: 8, checklist_template_name: "Preventiva 80k — Completa", items_count: 76 },
      ],
    },
    {
      id: "plan-carretas-15k",
      name: "Plano Implementos & Carretas Sider/Graneleiro",
      vehicle_kind: "trailer",
      brand_model: "Randon / Guerra / Facchini",
      interval_km: 15000,
      interval_hours: 400,
      interval_days: 60,
      warning_km: 2000,
      active_vehicles: 68,
      enabled: true,
      sequence_steps: [
        { order: 1, label: "Revisão Eixos, Rolamentos e Lonas (15.000 km)", multiplier: 1, checklist_template_name: "Preventiva Carreta 15k", items_count: 30 },
        { order: 2, label: "Revisão Pino Rei, Suspensão Pneumática e Freio ABS (30.000 km)", multiplier: 2, checklist_template_name: "Preventiva Carreta 30k", items_count: 46 },
      ],
    },
  ] as PreventivePlan[],
  calculators: [
    { id: "calc-01", name: "Calculadora Horímetro & Odômetro Frota Pesada", plan_id: "plan-pesados-20k", plan_name: "Plano Ouro Cavalos Mecânicos (Ciclo 10k/20k/40k/80k)", trigger_mode: "hybrid", auto_open_os: true, enabled: true, last_run_at: new Date(Date.now() - 600_000).toISOString(), evaluated_vehicles: 42, triggered_count: 5 },
    { id: "calc-02", name: "Calculadora Implementos Rodoviários", plan_id: "plan-carretas-15k", plan_name: "Plano Implementos & Carretas Sider/Graneleiro", trigger_mode: "odometer", auto_open_os: true, enabled: true, last_run_at: new Date(Date.now() - 1800_000).toISOString(), evaluated_vehicles: 68, triggered_count: 3 },
  ] as PreventiveCalculator[],
  preventiveRuler: [
    { vehicle_id: "vehicle-e2e", vehicle_plate: "ABC1D23", fleet_number: "F-042", unit_name: "São Bernardo/SP", plan_name: "Plano Ouro Cavalos Mecânicos", current_km: 412880, last_service_km: 392000, next_service_km: 412000, remaining_km: -880, status: "vencida", next_step_label: "Preventiva Nível 2 (20.000 km)" },
    { vehicle_id: "vehicle-overdue", vehicle_plate: "OLD1D23", fleet_number: "F-019", unit_name: "São Bernardo/SP", plan_name: "Plano Ouro Cavalos Mecânicos", current_km: 398900, last_service_km: 380000, next_service_km: 400000, remaining_km: 1100, status: "proxima", next_step_label: "Preventiva Nível 4 (80.000 km)" },
    { vehicle_id: "veh-betim-01", vehicle_plate: "XYZ9K88", fleet_number: "F-108", unit_name: "Betim", plan_name: "Plano Ouro Cavalos Mecânicos", current_km: 214300, last_service_km: 210000, next_service_km: 220000, remaining_km: 5700, status: "em_dia", next_step_label: "Preventiva Nível 1 (10.000 km)" },
    { vehicle_id: "veh-betim-02", vehicle_plate: "QWE4R56", fleet_number: "F-112", unit_name: "Betim", plan_name: "Plano Implementos & Carretas", current_km: 150200, last_service_km: 135000, next_service_km: 150000, remaining_km: -200, status: "em_atraso", next_step_label: "Revisão Eixos e Lonas (15.000 km)" },
  ] as PreventiveStatusRow[],
  parts: [
    { id: "contra-golpe", sku: "CG-290-01", name: "Kit contra-golpe quinta roda Jost", category: "Contra-golpe", brand: "Jost", unit_cost: 890, sla_hours: 4, supplier_name: "Rodobens Comercial", abc_curve: "A", nc_category_code: "contra_golpe" },
    { id: "borrachao", sku: "BR-UN-14", name: "Borrachão de para-lama reforçado", category: "Borrachão", brand: "Randon Parts", unit_cost: 145.9, sla_hours: 8, supplier_name: "Caminhão Peças BR", abc_curve: "B", nc_category_code: "borrachao" },
    { id: "freio", sku: "FR-22-095", name: "Kit freio de serviço e válvula relé Knorr", category: "Freio de serviço", brand: "Knorr-Bremse", unit_cost: 1280, sla_hours: 4, supplier_name: "Diesel Norte", abc_curve: "A", nc_category_code: "freios" },
    { id: "para-brisa", sku: "PB-LAM-440", name: "Para-brisa laminado verde degradê FH", category: "Para-brisa", brand: "Pilkington", unit_cost: 2190, sla_hours: 12, supplier_name: "Vidros Estrada", abc_curve: "A", nc_category_code: "para_brisa" },
    { id: "cabos", sku: "CA-ACO-08", name: "Jogo de cabos de aço 3/8 galvanizado", category: "Cabos de aço", brand: "Cimaf", unit_cost: 460, sla_hours: 8, supplier_name: "Implementos Sul", abc_curve: "C", nc_category_code: "cabos_aco" },
    { id: "pneus", sku: "PN-29580-R225", name: "Pneu 295/80 R22.5 Michelin X Multi Z", category: "Pneus", brand: "Michelin", unit_cost: 2380, sla_hours: 6, supplier_name: "Pneus Forte", abc_curve: "A", nc_category_code: "pneus" },
    { id: "oleo", sku: "OL-10W40-KIT", name: "Filtro + Óleo Motor 10W40 Sintético (40L)", category: "Óleo", brand: "Mobil Delvac", unit_cost: 735, sla_hours: 4, supplier_name: "Lubrificantes Centro", abc_curve: "B", nc_category_code: "oleo" },
  ] as PartCatalogItem[],
  partRequests: [
    { id: "REQ-0001", code: "REQ-0001", part_id: "freio", part_name: "Kit freio de serviço e válvula relé Knorr", part_sku: "FR-22-095", vehicle_id: "vehicle-e2e", vehicle_plate: "ABC1D23", unit_id: "unit-sbc", unit_name: "São Bernardo/SP", quantity: 1, unit_cost: 1280, total_cost: 1280, status: "pending", work_order_code: "OS-2026-0841", created_at: new Date(Date.now() - 3600_000).toISOString() },
    { id: "REQ-0002", code: "REQ-0002", part_id: "contra-golpe", part_name: "Kit contra-golpe quinta roda Jost", part_sku: "CG-290-01", vehicle_id: "vehicle-overdue", vehicle_plate: "OLD1D23", unit_id: "unit-sbc", unit_name: "São Bernardo/SP", quantity: 2, unit_cost: 890, total_cost: 1780, status: "approved", work_order_code: "OS-2026-0842", created_at: new Date(Date.now() - 7200_000).toISOString() },
    { id: "REQ-0003", code: "REQ-0003", part_id: "pneus", part_name: "Pneu 295/80 R22.5 Michelin X Multi Z", part_sku: "PN-29580-R225", vehicle_id: "vehicle-e2e", vehicle_plate: "ABC1D23", unit_id: "unit-betim", unit_name: "Betim", quantity: 4, unit_cost: 2380, total_cost: 9520, status: "received", work_order_code: "OS-2026-0839", created_at: new Date(Date.now() - 86400_000).toISOString() },
  ] as PartRequestItem[],
  stockItems: [
    { id: "stk-01", part_id: "contra-golpe", sku: "CG-290-01", name: "Kit contra-golpe quinta roda Jost", unit_id: "unit-sbc", unit_name: "São Bernardo/SP", aisle: "Rua A", shelf: "Prat. 02", bin: "Pos. 04", abc_curve: "A", balance: 18, reserved: 2, minimum: 12, reorder_point: 16, unit_cost: 890, qr_code: "KX-STK-CG29001-SBC", label_printed_at: new Date(Date.now() - 86400_000).toISOString() },
    { id: "stk-02", part_id: "borrachao", sku: "BR-UN-14", name: "Borrachão de para-lama reforçado", unit_id: "unit-sbc", unit_name: "São Bernardo/SP", aisle: "Rua B", shelf: "Prat. 01", bin: "Pos. 09", abc_curve: "B", balance: 8, reserved: 1, minimum: 10, reorder_point: 14, unit_cost: 145.9, qr_code: "KX-STK-BRUN14-SBC" },
    { id: "stk-03", part_id: "freio", sku: "FR-22-095", name: "Kit freio de serviço e válvula relé Knorr", unit_id: "unit-sbc", unit_name: "São Bernardo/SP", aisle: "Rua A", shelf: "Prat. 01", bin: "Pos. 01", abc_curve: "A", balance: 3, reserved: 1, minimum: 5, reorder_point: 8, unit_cost: 1280, qr_code: "KX-STK-FR22095-SBC" },
    { id: "stk-04", part_id: "para-brisa", sku: "PB-LAM-440", name: "Para-brisa laminado verde degradê FH", unit_id: "unit-betim", unit_name: "Betim", aisle: "Rua C", shelf: "Prat. Vidros", bin: "Box 02", abc_curve: "A", balance: 2, reserved: 1, minimum: 4, reorder_point: 6, unit_cost: 2190, qr_code: "KX-STK-PBLAM440-BTG" },
    { id: "stk-05", part_id: "pneus", sku: "PN-29580-R225", name: "Pneu 295/80 R22.5 Michelin X Multi Z", unit_id: "unit-betim", unit_name: "Betim", aisle: "Rua D", shelf: "Porta-Pneus", bin: "Lote 12", abc_curve: "A", balance: 12, reserved: 4, minimum: 8, reorder_point: 12, unit_cost: 2380, qr_code: "KX-STK-PN29580-BTG", label_printed_at: new Date(Date.now() - 172800_000).toISOString() },
    { id: "stk-06", part_id: "oleo", sku: "OL-10W40-KIT", name: "Filtro + Óleo Motor 10W40 Sintético (40L)", unit_id: "unit-sbc", unit_name: "São Bernardo/SP", aisle: "Rua B", shelf: "Prat. 04", bin: "Tambor 02", abc_curve: "B", balance: 30, reserved: 3, minimum: 20, reorder_point: 25, unit_cost: 735, qr_code: "KX-STK-OL10W40-SBC" },
  ] as StockInventoryItem[],
  stockMovements: [
    { id: "mov-01", stock_item_id: "stk-03", part_name: "Kit freio de serviço e válvula relé Knorr", sku: "FR-22-095", unit_name: "São Bernardo/SP", kind: "reserve", stage: "separated", quantity: 1, vehicle_plate: "ABC1D23", work_order_code: "OS-2026-0841", actor_name: "Ricardo Almoxarife", occurred_at: new Date(Date.now() - 3600_000).toISOString() },
    { id: "mov-02", stock_item_id: "stk-01", part_name: "Kit contra-golpe quinta roda Jost", sku: "CG-290-01", unit_name: "São Bernardo/SP", kind: "out", stage: "applied", quantity: 1, vehicle_plate: "OLD1D23", work_order_code: "OS-2026-0842", actor_name: "Ricardo Almoxarife", occurred_at: new Date(Date.now() - 7200_000).toISOString() },
    { id: "mov-03", stock_item_id: "stk-05", part_name: "Pneu 295/80 R22.5 Michelin X Multi Z", sku: "PN-29580-R225", unit_name: "Betim", kind: "in", stage: "applied", quantity: 8, actor_name: "Recebimento NF-88412", occurred_at: new Date(Date.now() - 86400_000).toISOString() },
  ] as StockMovement[],
  acquisitions: [
    {
      id: "acq-01",
      code: "ACQ-2026-019",
      title: "Reposição Crítica Freios & Para-brisa Frota Pesada",
      unit_id: "unit-sbc",
      unit_name: "São Bernardo/SP",
      vehicle_plate: "ABC1D23",
      work_order_code: "OS-2026-0841",
      phase: "2_quoting",
      priority: "critical_aog",
      created_at: new Date(Date.now() - 14400_000).toISOString(),
      external_supplier_token: "ext-quote-acq019-token",
      items: [
        { id: "item-freio", part_id: "freio", sku: "FR-22-095", name: "Kit freio de serviço e válvula relé Knorr", quantity: 4, reference_price: 1280 },
        { id: "item-parabrisa", part_id: "para-brisa", sku: "PB-LAM-440", name: "Para-brisa laminado verde degradê FH", quantity: 2, reference_price: 2190 },
        { id: "item-contragolpe", part_id: "contra-golpe", sku: "CG-290-01", name: "Kit contra-golpe quinta roda Jost", quantity: 3, reference_price: 890 },
      ],
      quotes: [
        { supplier_id: "diesel-norte", supplier_name: "Diesel Norte", item_id: "item-freio", unit_price: 1140, lead_days: 1, brand_offered: "Knorr-Bremse Original", in_stock: true, selected: true },
        { supplier_id: "rodobens", supplier_name: "Rodobens Comercial", item_id: "item-freio", unit_price: 1265, lead_days: 2, brand_offered: "Knorr-Bremse", in_stock: true },
        { supplier_id: "pneus-forte", supplier_name: "Pneus Forte", item_id: "item-freio", unit_price: 1290, lead_days: 1, brand_offered: "Wabco Equivalente", in_stock: true },
        { supplier_id: "diesel-norte", supplier_name: "Diesel Norte", item_id: "item-parabrisa", unit_price: 2150, lead_days: 3, brand_offered: "Pilkington", in_stock: true },
        { supplier_id: "rodobens", supplier_name: "Rodobens Comercial", item_id: "item-parabrisa", unit_price: 1920, lead_days: 2, brand_offered: "Pilkington OEM", in_stock: true, selected: true },
        { supplier_id: "pneus-forte", supplier_name: "Pneus Forte", item_id: "item-parabrisa", unit_price: 2090, lead_days: 1, brand_offered: "Fanavid", in_stock: true },
        { supplier_id: "diesel-norte", supplier_name: "Diesel Norte", item_id: "item-contragolpe", unit_price: 870, lead_days: 2, brand_offered: "Jost", in_stock: true },
        { supplier_id: "rodobens", supplier_name: "Rodobens Comercial", item_id: "item-contragolpe", unit_price: 795, lead_days: 1, brand_offered: "Jost Original", in_stock: true, selected: true },
        { supplier_id: "pneus-forte", supplier_name: "Pneus Forte", item_id: "item-contragolpe", unit_price: 840, lead_days: 1, brand_offered: "Jost", in_stock: true },
      ],
      chats: [
        { id: "ch-1", channel: "supplier", author: "Diesel Norte (Comercial)", message: "Consigo manter R$ 1.140 no kit Knorr para faturamento hoje com entrega amanhã cedo em SBC.", created_at: new Date(Date.now() - 7200_000).toISOString() },
        { id: "ch-2", channel: "internal", author: "Carlos Mendes (Oficina)", message: "Confirmado que o código FR-22-095 serve nos dois FH 460 parados.", created_at: new Date(Date.now() - 5400_000).toISOString() },
        { id: "ch-3", channel: "approver", author: "Diretoria Operações", message: "Liberada compra fatiada (Best-Mix) entre Diesel Norte e Rodobens para maximizar economia.", created_at: new Date(Date.now() - 1800_000).toISOString() },
      ],
    },
    {
      id: "acq-02",
      code: "ACQ-2026-018",
      title: "Compra Programada Pneus 295/80 R22.5 — Lote Betim",
      unit_id: "unit-betim",
      unit_name: "Betim",
      phase: "4_purchase_orders",
      priority: "normal",
      created_at: new Date(Date.now() - 172800_000).toISOString(),
      purchase_order_code: "PO-2026-4410",
      nf_number: "NF-88412",
      nf_key: "31261119773104000188550010000884121004928114",
      external_supplier_token: "ext-quote-acq018-token",
      items: [
        { id: "item-pneu", part_id: "pneus", sku: "PN-29580-R225", name: "Pneu 295/80 R22.5 Michelin X Multi Z", quantity: 8, reference_price: 2380 },
      ],
      quotes: [
        { supplier_id: "pneus-forte", supplier_name: "Pneus Forte", item_id: "item-pneu", unit_price: 2210, lead_days: 1, brand_offered: "Michelin X Multi Z", in_stock: true, selected: true },
      ],
      chats: [],
    },
  ] as AcquisitionOrder[],
  budgets: [
    { id: "bdg-01", code: "ORC-2026-0312", work_order_code: "OS-2026-0841", vehicle_plate: "ABC1D23", workshop_name: "Oficina Central — Box 01", total_parts: 1480, total_labor: 500, total_amount: 1980, status: "pending_approval", requires_2fa: true, external_token: "ext-budget-0312-token", created_at: new Date(Date.now() - 5400_000).toISOString() },
    { id: "bdg-02", code: "ORC-2026-0311", work_order_code: "OS-2026-0842", vehicle_plate: "OLD1D23", workshop_name: "Oficina Central — Box 01", total_parts: 1780, total_labor: 420, total_amount: 2200, status: "approved", requires_2fa: true, external_token: "ext-budget-0311-token", created_at: new Date(Date.now() - 28800_000).toISOString() },
  ] as BudgetApproval[],
  robots: [
    {
      id: "rob-01",
      name: "Bloqueio Imediato + OS + Alerta em NC Crítica de Freio/Direção",
      description: "Dispara ao receber vistoria reprovada com item crítico, move card para Triagem, abre OS corretiva e notifica gestor por WhatsApp/E-mail.",
      enabled: true,
      trigger_summary: "trigger:form-answered (Vistoria Pré-Viagem)",
      runs_count: 142,
      last_run_at: new Date(Date.now() - 300_000).toISOString(),
      last_status: "success",
      nodes: [
        { node_key: "n-1", node_kind: "trigger", type: "trigger:form-answered", label: "Quando Vistoria Pré-Viagem é respondida", config: { template_kind: "pre_trip" }, parent_keys: [], children_keys: ["n-2"] },
        { node_key: "n-2", node_kind: "condition", type: "condition:form-answer", label: "Se severidade == Crítica E categoria IN [Freios, Direção]", config: { operator: "in", values: ["freios", "direcao"], severity: "critical" }, parent_keys: ["n-1"], children_keys: ["n-3", "n-4", "n-5"] },
        { node_key: "n-3", node_kind: "action", type: "action:update-field", label: "Bloquear veículo no pátio (status = blocked)", config: { field: "vehicle.status", value: "blocked" }, parent_keys: ["n-2"], children_keys: [] },
        { node_key: "n-4", node_kind: "action", type: "action:move-card", label: "Criar/Mover Card no Kanban para '1. Triagem / Abertas'", config: { board_id: "board-manutencao", column_id: "col-triagem" }, parent_keys: ["n-2"], children_keys: [] },
        { node_key: "n-5", node_kind: "action", type: "action:send-email", label: "Disparar Template 'Alerta Bloqueio Crítico' com |client_view_url|", config: { template_id: "tpl-bloqueio" }, parent_keys: ["n-2"], children_keys: [] },
      ],
    },
    {
      id: "rob-02",
      name: "Gatilho Preventiva Automática + Cesta de Compras",
      description: "Quando a calculadora preventiva detecta veículo a menos de 1.500 km da revisão, agenda OS preventiva e reserva kit no almoxarifado.",
      enabled: true,
      trigger_summary: "trigger:preventive (Calculadora Frota Pesada)",
      runs_count: 68,
      last_run_at: new Date(Date.now() - 1800_000).toISOString(),
      last_status: "success",
      nodes: [
        { node_key: "p-1", node_kind: "trigger", type: "trigger:preventive", label: "Calculadora Preventiva atinge janela de atenção (1.500 km)", config: { calculator_id: "calc-01" }, parent_keys: [], children_keys: ["p-2"] },
        { node_key: "p-2", node_kind: "condition", type: "condition:compare-fields", label: "Se veículo não possui OS Preventiva aberta", config: { field: "open_preventive_os", operator: "eq", value: 0 }, parent_keys: ["p-1"], children_keys: ["p-3", "p-4"] },
        { node_key: "p-3", node_kind: "action", type: "action:schedule-formanswer", label: "Gerar OS Preventiva e vincular Checklist do Plano", config: { assign_workshop: "nearest_homologated" }, parent_keys: ["p-2"], children_keys: [] },
        { node_key: "p-4", node_kind: "action", type: "action:add-tag", label: "Reservar Kit no Almoxarifado ou adicionar à Cesta de Compras", config: { tag: "Preventiva Programada" }, parent_keys: ["p-2"], children_keys: [] },
      ],
    },
  ] as AutomationRobot[],
  invoices: [
    { id: "inv-01", nf_number: "000.088.412", nf_series: "1", access_key: "31261119773104000188550010000884121004928114", supplier_name: "Pneus Forte Atacado", unit_name: "Betim", work_order_code: "OS-2026-0839", budget_code: "ORC-2026-0304", acquisition_code: "ACQ-2026-018", os_amount: 17680, budget_amount: 17680, nf_amount: 17680, divergence_amount: 0, match_status: "matched", issued_at: new Date(Date.now() - 86400_000).toISOString(), due_at: new Date(Date.now() + 20 * 86400_000).toISOString() },
    { id: "inv-02", nf_number: "000.142.901", nf_series: "2", access_key: "35261114289102000190550020001429011008812390", supplier_name: "Oficina Central — Box 01", unit_name: "São Bernardo/SP", work_order_code: "OS-2026-0841", budget_code: "ORC-2026-0312", os_amount: 1980, budget_amount: 1980, nf_amount: 2190, divergence_amount: 210, match_status: "divergent", issued_at: new Date(Date.now() - 14400_000).toISOString(), due_at: new Date(Date.now() + 14 * 86400_000).toISOString() },
    { id: "inv-03", nf_number: "000.055.118", nf_series: "1", access_key: "35261160891220000171550010000551181003341002", supplier_name: "Rodobens Comercial Pesados", unit_name: "São Bernardo/SP", work_order_code: "OS-2026-0842", budget_code: "ORC-2026-0311", os_amount: 2200, budget_amount: 2200, nf_amount: 2200, divergence_amount: 0, match_status: "reconciled", issued_at: new Date(Date.now() - 172800_000).toISOString(), due_at: new Date(Date.now() + 10 * 86400_000).toISOString() },
  ] as FinancialInvoice[],
  drivers: [
    { id: "drv-01", name: "João Batista Ferreira", cpf_masked: "***.418.920-**", cnh_number: "04918273641", cnh_category: "AE", cnh_expires_at: "2028-04-15", unit_name: "São Bernardo/SP", phone: "(11) 98812-4401", status: "active", score: 96, inspections_count: 184 },
    { id: "drv-02", name: "Roberto Carlos Silveira", cpf_masked: "***.772.104-**", cnh_number: "03829104912", cnh_category: "AE", cnh_expires_at: "2027-09-22", unit_name: "Betim", phone: "(31) 99104-2280", status: "active", score: 92, inspections_count: 149 },
    { id: "drv-03", name: "Antônio Marcos Souza", cpf_masked: "***.109.553-**", cnh_number: "02918374650", cnh_category: "E", cnh_expires_at: "2026-11-18", unit_name: "São Bernardo/SP", phone: "(11) 97411-8090", status: "active", score: 84, inspections_count: 112 },
  ] as DriverRecord[],
  customFields: [
    { id: "cf-01", code: "horimetro_motor", label: "Horímetro do Motor (h)", entity: "vehicle", group_name: "Telemetria & Preventiva", field_type: "NUMERIC", required: true, options: [], auto_updated_by_question: "horimetro_atual" },
    { id: "cf-02", code: "fabricante_quinta_roda", label: "Fabricante da Quinta Roda", entity: "vehicle", group_name: "Acoplamento & Implemento", field_type: "SINGLE_CHOICE", required: false, options: ["Jost", "Fontaine", "Maxion"] },
    { id: "cf-03", code: "numero_lacre_bau", label: "Número do Lacre de Carga", entity: "checklist", group_name: "Segurança Patrimonial", field_type: "TEXT", required: true, options: [] },
    { id: "cf-04", code: "custo_hora_box", label: "Taxa Hora Técnica Homologada", entity: "service_order", group_name: "Custos de Oficina", field_type: "CURRENCY", required: true, options: [] },
  ] as CustomFieldDef[],
  commTemplates: [
    { id: "tpl-bloqueio", name: "Alerta de Bloqueio Crítico de Veículo", channel: "whatsapp", event_trigger: "vehicle.blocked", subject: "🚨 Bloqueio Preventivo — Placa {{vehicle_plate}}", body_template: "Veículo {{vehicle_plate}} bloqueado na unidade {{unit_name}} por NC crítica (#{{codeLabel}}#). Acesse a evidência: |client_view_url| ou OS: |document_url|", variables: ["vehicle_plate", "unit_name", "codeLabel", "|client_view_url|", "|document_url|"], updated_at: new Date(Date.now() - 86400_000).toISOString() },
    { id: "tpl-cotacao", name: "Convite de Cotação para Fornecedor Homologado", channel: "email", event_trigger: "acquisition.quoting", subject: "Cotação Aberta {{acquisition_code}} — {{unit_name}}", body_template: "Olá {{supplier_name}}, responda à cotação {{acquisition_code}} sem necessidade de login pelo portal seguro: |form_web_url|", variables: ["supplier_name", "acquisition_code", "unit_name", "|form_web_url|"], updated_at: new Date(Date.now() - 172800_000).toISOString() },
    { id: "tpl-orcamento-2fa", name: "Aprovação Externa de Orçamento (Com 2FA)", channel: "email", event_trigger: "budget.pending_approval", subject: "Aprovação de Orçamento {{budget_code}} — Veículo {{vehicle_plate}}", body_template: "Orçamento {{budget_code}} no valor de {{total_amount}} aguarda aprovação com token 2FA em: |client_view_url|", variables: ["budget_code", "vehicle_plate", "total_amount", "|client_view_url|"], updated_at: new Date(Date.now() - 259200_000).toISOString() },
  ] as CommTemplate[],
  uploads: [
    { id: "up-01", entity: "vehicles", filename: "frota_transnorte_lote_nov2026.xlsx", total_rows: 450, processed_rows: 450, error_rows: 0, status: "completed", created_at: new Date(Date.now() - 172800_000).toISOString() },
    { id: "up-02", entity: "parts", filename: "catalogo_pecas_curva_abc.csv", total_rows: 1280, processed_rows: 1278, error_rows: 2, status: "completed", created_at: new Date(Date.now() - 86400_000).toISOString() },
  ] as BulkUploadJob[],
  mlModels: [
    { id: "ml-01", name: "Detector de Desgaste de Sulco & Deformação de Pneus", category: "Pneus", version: "v3.4-onnx", precision_pct: 96.8, recall_pct: 94.2, inspections_analyzed: 18420, anomalies_detected: 412, auto_block_on_critical: true, status: "active" },
    { id: "ml-02", name: "Validador de Trinca em Para-brisa & Retrovisores", category: "Para-brisa", version: "v2.9-vision", precision_pct: 95.1, recall_pct: 92.7, inspections_analyzed: 14200, anomalies_detected: 189, auto_block_on_critical: false, status: "active" },
    { id: "ml-03", name: "Classificador de Vazamento de Óleo / Fluido Pneumático", category: "Freio de serviço & Motor", version: "v3.1-vision", precision_pct: 94.4, recall_pct: 91.8, inspections_analyzed: 9850, anomalies_detected: 276, auto_block_on_critical: true, status: "active" },
  ] as VisualAiModel[],
};

export function computeBestMix(acq: AcquisitionOrder): BestMixResult {
  const referenceTotal = acq.items.reduce((sum, item) => sum + item.reference_price * item.quantity, 0);
  const lowestAllocations: BestMixAllocation[] = [];
  const fastestAllocations: BestMixAllocation[] = [];

  for (const item of acq.items) {
    const candidates = acq.quotes.filter((q) => q.item_id === item.id);
    const cheapest = [...candidates].sort((a, b) => a.unit_price - b.unit_price || a.lead_days - b.lead_days)[0];
    const fastest = [...candidates].sort((a, b) => a.lead_days - b.lead_days || a.unit_price - b.unit_price)[0];
    if (cheapest) {
      lowestAllocations.push({
        item_id: item.id,
        item_name: item.name,
        quantity: item.quantity,
        supplier_id: cheapest.supplier_id,
        supplier_name: cheapest.supplier_name,
        unit_price: cheapest.unit_price,
        total_price: cheapest.unit_price * item.quantity,
        lead_days: cheapest.lead_days,
      });
    }
    if (fastest) {
      fastestAllocations.push({
        item_id: item.id,
        item_name: item.name,
        quantity: item.quantity,
        supplier_id: fastest.supplier_id,
        supplier_name: fastest.supplier_name,
        unit_price: fastest.unit_price,
        total_price: fastest.unit_price * item.quantity,
        lead_days: fastest.lead_days,
      });
    }
  }

  const lowestTotal = lowestAllocations.reduce((sum, a) => sum + a.total_price, 0);
  const lowestMaxLead = lowestAllocations.reduce((max, a) => Math.max(max, a.lead_days), 0);
  const fastestTotal = fastestAllocations.reduce((sum, a) => sum + a.total_price, 0);
  const fastestMaxLead = fastestAllocations.reduce((max, a) => Math.max(max, a.lead_days), 0);

  const supplierIds = Array.from(new Set(acq.quotes.map((q) => q.supplier_id)));
  let singleBest = { supplier_id: "diesel-norte", supplier_name: "Diesel Norte", total: referenceTotal, max_lead_days: 3 };
  let bestSingleTotal = Number.POSITIVE_INFINITY;
  for (const sid of supplierIds) {
    const quotes = acq.quotes.filter((q) => q.supplier_id === sid);
    if (quotes.length === acq.items.length) {
      const total = acq.items.reduce((sum, it) => {
        const q = quotes.find((c) => c.item_id === it.id);
        return sum + (q ? q.unit_price * it.quantity : it.reference_price * it.quantity);
      }, 0);
      const maxLead = quotes.reduce((m, q) => Math.max(m, q.lead_days), 0);
      if (total < bestSingleTotal) {
        bestSingleTotal = total;
        singleBest = { supplier_id: sid, supplier_name: quotes[0]?.supplier_name ?? sid, total, max_lead_days: maxLead };
      }
    }
  }

  const savings = Math.max(0, referenceTotal - lowestTotal);
  return {
    acquisition_id: acq.id,
    reference_total: referenceTotal,
    lowest_price_mix: {
      total: lowestTotal,
      max_lead_days: lowestMaxLead,
      savings,
      savings_pct: referenceTotal > 0 ? (savings / referenceTotal) * 100 : 0,
      allocations: lowestAllocations,
    },
    fastest_delivery_mix: {
      total: fastestTotal,
      max_lead_days: fastestMaxLead,
      savings: Math.max(0, referenceTotal - fastestTotal),
      allocations: fastestAllocations,
    },
    single_supplier_best: singleBest,
  };
}

async function requestOps<T>(path: string, init: RequestInit | undefined, fallback: () => T): Promise<T> {
  try {
    const headers = new Headers(init?.headers);
    headers.set("Content-Type", "application/json");
    const tenant = getActiveTenant();
    if (tenant) headers.set("X-Tenant-Id", tenant);
    const csrf = getCsrfToken();
    if (csrf && init?.method && init.method !== "GET" && init.method !== "HEAD") {
      headers.set("X-CSRF-Token", csrf);
    }
    const response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
    if (!response.ok) return fallback();
    const data = (await response.json()) as T & { __use_fallback?: boolean };
    if (data && typeof data === "object" && "__use_fallback" in data && data.__use_fallback) {
      return fallback();
    }
    return data;
  } catch {
    return fallback();
  }
}

function firstItem<T>(arr: T[]): T {
  const item = arr[0];
  if (!item) throw new Error("Empty fallback array");
  return item;
}

export const opsApi = {
  listBoards: () => requestOps("/ops/boards", undefined, () => ({ items: fallbackStore.boards, offenders: fallbackStore.offenders })),
  moveCard: (boardId: string, cardId: string, columnId: string) =>
    requestOps(`/ops/boards/${boardId}/cards/${cardId}/move`, { method: "POST", body: JSON.stringify({ column_id: columnId }) }, () => {
      for (const board of fallbackStore.boards) {
        const card = board.cards.find((c) => c.id === cardId);
        if (card) {
          card.column_id = columnId;
          card.entered_stage_at = new Date().toISOString();
          return card;
        }
      }
      return firstItem(firstItem(fallbackStore.boards).cards);
    }),
  addCardComment: (boardId: string, cardId: string, body: string) =>
    requestOps(`/ops/boards/${boardId}/cards/${cardId}/comments`, { method: "POST", body: JSON.stringify({ body }) }, () => {
      const mentions = Array.from(body.matchAll(/@([a-zA-Z0-9._-]+)/g)).map((m) => m[1] ?? "");
      const comment: KanbanComment = { id: `c-${Date.now()}`, author_name: "Operador Autenticado", body, mentions, created_at: new Date().toISOString() };
      for (const board of fallbackStore.boards) {
        const card = board.cards.find((c) => c.id === cardId);
        if (card) card.comments.push(comment);
      }
      return comment;
    }),
  toggleCardTask: (boardId: string, cardId: string, taskId: string) =>
    requestOps(`/ops/boards/${boardId}/cards/${cardId}/tasks/${taskId}/toggle`, { method: "POST" }, () => {
      for (const board of fallbackStore.boards) {
        const card = board.cards.find((c) => c.id === cardId);
        const task = card?.tasks.find((t) => t.id === taskId);
        if (task) task.done = !task.done;
      }
      return { ok: true };
    }),
  listServiceOrders: () => requestOps("/ops/service-orders", undefined, () => ({ items: fallbackStore.serviceOrders, service_centers: fallbackStore.serviceCenters })),
  createServiceOrder: (payload: Partial<ServiceOrderItem>) =>
    requestOps("/ops/service-orders", { method: "POST", body: JSON.stringify(payload) }, () => {
      const created: ServiceOrderItem = {
        id: `os-${Date.now()}`,
        code: `OS-2026-${String(850 + fallbackStore.serviceOrders.length)}`,
        parent_id: payload.parent_id,
        vehicle_id: payload.vehicle_id ?? "vehicle-e2e",
        vehicle_plate: payload.vehicle_plate ?? "ABC1D23",
        unit_id: payload.unit_id ?? "unit-sbc",
        unit_name: payload.unit_name ?? "São Bernardo/SP",
        kind: payload.kind ?? "corrective",
        category: payload.category ?? "Freios",
        step: "open",
        title: payload.title ?? "Nova Ordem de Serviço",
        workshop_id: payload.workshop_id ?? "sc-01",
        workshop_name: payload.workshop_name ?? "Oficina Central — Box 01",
        odometer_km: payload.odometer_km ?? 412880,
        estimated_cost: payload.estimated_cost ?? 950,
        actual_cost: 0,
        sla_hours: payload.sla_hours ?? 8,
        started_at: new Date().toISOString(),
        external_token: `ext-os-${Date.now()}`,
        children_count: 0,
        chat_messages: [],
      };
      fallbackStore.serviceOrders = [created, ...fallbackStore.serviceOrders];
      return created;
    }),
  advanceServiceOrder: (id: string, step: ServiceOrderItem["step"]) =>
    requestOps(`/ops/service-orders/${id}/step`, { method: "POST", body: JSON.stringify({ step }) }, () => {
      const order = fallbackStore.serviceOrders.find((o) => o.id === id);
      if (order) {
        order.step = step;
        if (step === "completed") order.completed_at = new Date().toISOString();
      }
      return order ?? firstItem(fallbackStore.serviceOrders);
    }),
  listPreventive: () =>
    requestOps("/ops/preventive", undefined, () => ({
      plans: fallbackStore.preventivePlans,
      calculators: fallbackStore.calculators,
      ruler: fallbackStore.preventiveRuler,
    })),
  executeCalculator: (id: string) =>
    requestOps(`/ops/preventive/calculators/${id}/execute`, { method: "POST" }, () => {
      const calc = fallbackStore.calculators.find((c) => c.id === id);
      if (calc) {
        calc.last_run_at = new Date().toISOString();
        calc.triggered_count += 1;
      }
      return { executed: true, calculator: calc ?? firstItem(fallbackStore.calculators), generated_orders: 2 };
    }),
  createPreventivePlan: (payload: Partial<PreventivePlan>) =>
    requestOps("/ops/preventive/plans", { method: "POST", body: JSON.stringify(payload) }, () => {
      const plan: PreventivePlan = {
        id: `plan-${Date.now()}`,
        name: payload.name ?? "Novo Plano Preventivo",
        vehicle_kind: payload.vehicle_kind ?? "tractor",
        brand_model: payload.brand_model ?? "Multimarca",
        interval_km: payload.interval_km ?? 15000,
        interval_hours: payload.interval_hours ?? 300,
        interval_days: payload.interval_days ?? 60,
        warning_km: payload.warning_km ?? 1500,
        active_vehicles: 12,
        enabled: true,
        sequence_steps: payload.sequence_steps ?? [
          { order: 1, label: "Preventiva Nível 1", multiplier: 1, checklist_template_name: "Checklist Preventiva", items_count: 25 },
        ],
      };
      fallbackStore.preventivePlans = [plan, ...fallbackStore.preventivePlans];
      return plan;
    }),
  listPartsAndRequests: () =>
    requestOps("/ops/parts", undefined, () => ({ catalog: fallbackStore.parts, requests: fallbackStore.partRequests })),
  createPartRequest: (payload: { part_id: string; vehicle_id: string; vehicle_plate: string; unit_id?: string; unit_name?: string; quantity: number }) =>
    requestOps("/ops/parts/requests", { method: "POST", body: JSON.stringify(payload) }, () => {
      const part = fallbackStore.parts.find((p) => p.id === payload.part_id) ?? firstItem(fallbackStore.parts);
      const created: PartRequestItem = {
        id: `REQ-${String(fallbackStore.partRequests.length + 1).padStart(4, "0")}`,
        code: `REQ-${String(fallbackStore.partRequests.length + 1).padStart(4, "0")}`,
        part_id: part.id,
        part_name: part.name,
        part_sku: part.sku,
        vehicle_id: payload.vehicle_id,
        vehicle_plate: payload.vehicle_plate,
        unit_id: payload.unit_id ?? "unit-sbc",
        unit_name: payload.unit_name ?? "São Bernardo/SP",
        quantity: payload.quantity,
        unit_cost: part.unit_cost,
        total_cost: part.unit_cost * payload.quantity,
        status: "pending",
        created_at: new Date().toISOString(),
      };
      fallbackStore.partRequests = [created, ...fallbackStore.partRequests];
      return created;
    }),
  listStock: () =>
    requestOps("/ops/stock", undefined, () => ({ items: fallbackStore.stockItems, movements: fallbackStore.stockMovements })),
  printStockLabels: (itemIds: string[], format: "thermal_zebra" | "a4_sheet") =>
    requestOps("/ops/stock/print-labels", { method: "POST", body: JSON.stringify({ item_ids: itemIds, format }) }, () => {
      const now = new Date().toISOString();
      for (const item of fallbackStore.stockItems) {
        if (itemIds.includes(item.id)) item.label_printed_at = now;
      }
      return { printed: itemIds.length, format, generated_at: now };
    }),
  generateReplenishmentAcquisition: (unitId?: string) =>
    requestOps("/ops/stock/replenishment", { method: "POST", body: JSON.stringify({ unit_id: unitId }) }, () => {
      const lowItems = fallbackStore.stockItems.filter((i) => (!unitId || i.unit_id === unitId) && i.balance <= i.reorder_point);
      const created: AcquisitionOrder = {
        id: `acq-${Date.now()}`,
        code: `ACQ-2026-0${20 + fallbackStore.acquisitions.length}`,
        title: `Ressuprimento Automático Almoxarifado (${lowItems.length} itens abaixo do ponto)`,
        unit_id: unitId ?? "unit-sbc",
        unit_name: "São Bernardo/SP",
        phase: "1_regulation",
        priority: "urgent",
        created_at: new Date().toISOString(),
        external_supplier_token: `ext-quote-${Date.now()}`,
        items: lowItems.map((it) => ({
          id: `item-${it.id}`,
          part_id: it.part_id,
          sku: it.sku,
          name: it.name,
          quantity: Math.max(4, it.reorder_point * 2 - it.balance),
          reference_price: it.unit_cost,
        })),
        quotes: [],
        chats: [],
      };
      fallbackStore.acquisitions = [created, ...fallbackStore.acquisitions];
      return created;
    }),
  listAcquisitions: () =>
    requestOps("/ops/acquisitions", undefined, () => ({
      acquisitions: fallbackStore.acquisitions,
      budgets: fallbackStore.budgets,
      distributors: fallbackStore.distributors,
    })),
  advanceAcquisitionPhase: (id: string, phase: AcquisitionOrder["phase"]) =>
    requestOps(`/ops/acquisitions/${id}/phase`, { method: "POST", body: JSON.stringify({ phase }) }, () => {
      const acq = fallbackStore.acquisitions.find((a) => a.id === id);
      if (acq) {
        acq.phase = phase;
        if (phase === "4_purchase_orders" && !acq.purchase_order_code) {
          acq.purchase_order_code = `PO-2026-${Math.floor(1000 + Math.random() * 9000)}`;
        }
      }
      return acq ?? firstItem(fallbackStore.acquisitions);
    }),
  submitSupplierQuote: (acqId: string, cell: AcquisitionQuoteCell) =>
    requestOps(`/ops/acquisitions/${acqId}/quotes`, { method: "POST", body: JSON.stringify(cell) }, () => {
      const acq = fallbackStore.acquisitions.find((a) => a.id === acqId);
      if (acq) {
        const idx = acq.quotes.findIndex((q) => q.supplier_id === cell.supplier_id && q.item_id === cell.item_id);
        if (idx >= 0) acq.quotes[idx] = cell;
        else acq.quotes.push(cell);
      }
      return acq ?? firstItem(fallbackStore.acquisitions);
    }),
  listRobots: () => requestOps("/ops/robots", undefined, () => ({ items: fallbackStore.robots })),
  executeRobot: (id: string) =>
    requestOps(`/ops/robots/${id}/execute`, { method: "POST" }, () => {
      const rob = fallbackStore.robots.find((r) => r.id === id);
      if (rob) {
        rob.runs_count += 1;
        rob.last_run_at = new Date().toISOString();
        rob.last_status = "success";
      }
      return { executed: true, robot: rob ?? firstItem(fallbackStore.robots) };
    }),
  toggleRobot: (id: string) =>
    requestOps(`/ops/robots/${id}/toggle`, { method: "POST" }, () => {
      const rob = fallbackStore.robots.find((r) => r.id === id);
      if (rob) rob.enabled = !rob.enabled;
      return rob ?? firstItem(fallbackStore.robots);
    }),
  listFinancial: () => requestOps("/ops/financial/invoices", undefined, () => ({ items: fallbackStore.invoices })),
  reconcileInvoice: (id: string, action: "approve_match" | "contest_divergence", note?: string) =>
    requestOps(`/ops/financial/invoices/${id}/reconcile`, { method: "POST", body: JSON.stringify({ action, note }) }, () => {
      const inv = fallbackStore.invoices.find((i) => i.id === id);
      if (inv) inv.match_status = action === "approve_match" ? "reconciled" : "divergent";
      return inv ?? firstItem(fallbackStore.invoices);
    }),
  listRegistries: () =>
    requestOps("/ops/registries", undefined, () => ({
      drivers: fallbackStore.drivers,
      service_centers: fallbackStore.serviceCenters,
      distributors: fallbackStore.distributors,
      custom_fields: fallbackStore.customFields,
      comm_templates: fallbackStore.commTemplates,
      uploads: fallbackStore.uploads,
      ml_models: fallbackStore.mlModels,
    })),
  createCustomField: (payload: Partial<CustomFieldDef>) =>
    requestOps("/ops/custom-fields", { method: "POST", body: JSON.stringify(payload) }, () => {
      const created: CustomFieldDef = {
        id: `cf-${Date.now()}`,
        code: payload.code ?? `campo_${Date.now()}`,
        label: payload.label ?? "Novo Campo Customizado",
        entity: payload.entity ?? "vehicle",
        group_name: payload.group_name ?? "Geral",
        field_type: payload.field_type ?? "TEXT",
        required: Boolean(payload.required),
        options: payload.options ?? [],
        auto_updated_by_question: payload.auto_updated_by_question,
      };
      fallbackStore.customFields = [created, ...fallbackStore.customFields];
      return created;
    }),
  createDriver: (payload: Partial<DriverRecord>) =>
    requestOps("/ops/drivers", { method: "POST", body: JSON.stringify(payload) }, () => {
      const created: DriverRecord = {
        id: `drv-${Date.now()}`,
        name: payload.name ?? "Novo Condutor",
        cpf_masked: payload.cpf_masked ?? "***.000.000-**",
        cnh_number: payload.cnh_number ?? "00011122233",
        cnh_category: payload.cnh_category ?? "AE",
        cnh_expires_at: payload.cnh_expires_at ?? "2028-12-31",
        unit_name: payload.unit_name ?? "São Bernardo/SP",
        phone: payload.phone ?? "(11) 99999-0000",
        status: "active",
        score: 100,
        inspections_count: 0,
      };
      fallbackStore.drivers = [created, ...fallbackStore.drivers];
      return created;
    }),
  runVisualAiSimulation: (modelId: string, vehiclePlate: string) =>
    requestOps(`/ops/ml-models/${modelId}/analyze`, { method: "POST", body: JSON.stringify({ vehicle_plate: vehiclePlate }) }, () => {
      const m = fallbackStore.mlModels.find((x) => x.id === modelId) ?? firstItem(fallbackStore.mlModels);
      m.inspections_analyzed += 1;
      m.anomalies_detected += 1;
      return {
        model_id: m.id,
        model_name: m.name,
        vehicle_plate: vehiclePlate,
        confidence_pct: 97.4,
        anomaly_found: true,
        severity: "critical",
        finding: `Anomalia detectada por visão computacional (${m.category}): sulco abaixo do limite TWI (1,4 mm) e desgaste irregular no ombro externo.`,
        recommended_action: "Bloquear veículo preventivamente e abrir OS Corretiva de Borracharia.",
        evaluated_at: new Date().toISOString(),
      };
    }),
  getExternalPortal: (scope: ExternalPortalPayload["scope"], token: string) =>
    requestOps<ExternalPortalPayload>(`/public/ext/${scope}/${token}`, undefined, () => ({
      token,
      scope,
      tenant_name: "TransNorte Logística S/A",
      title:
        scope === "checklist_open"
          ? "Vistoria Externa Sem Login (QR Code Pátio)"
          : scope === "os_external"
            ? "Portal Externo da Oficina Credenciada — OS-2026-0841"
            : scope === "quote_supplier"
              ? "Portal de Cotação do Fornecedor — ACQ-2026-019"
              : scope === "budget_approval_2fa"
                ? "Aprovação de Orçamento com Validação 2FA — ORC-2026-0312"
                : "Timeline Pública Auditável do Ativo — ABC1D23",
      subtitle: "Link seguro assinado com token temporário e trilha de auditoria IP/Timestamp",
      status: "active",
      expires_at: new Date(Date.now() + 72 * 3600_000).toISOString(),
      requires_2fa: scope === "budget_approval_2fa",
      data: {
        vehicle_plate: "ABC1D23",
        vehicle_model: "Volvo FH 460 6x2",
        unit_name: "São Bernardo/SP",
        work_order_code: "OS-2026-0841",
        acquisition_code: "ACQ-2026-019",
        budget_code: "ORC-2026-0312",
        total_amount: 1980,
      },
    })),
  submitExternalPortal: (scope: ExternalPortalPayload["scope"], token: string, payload: Record<string, unknown>) =>
    requestOps(`/public/ext/${scope}/${token}`, { method: "POST", body: JSON.stringify(payload) }, () => ({
      accepted: true,
      protocol: `KX-EXT-${Date.now()}`,
      submitted_at: new Date().toISOString(),
      payload,
    })),
};