// Package demo implementa a Etapa 7 da Parte 9: seed realista da transportadora
// demo (parceiro hypercloud, tenants transnorte e logsul) e injetor ao vivo de
// checklists. ids determinísticos (uuid v5 de namespace fixo + slug) para
// parceiro, tenants, unidades, usuários, template, versão, categorias, regras,
// devices e checklists — reexecutar o seed preserva logins e memberships e
// não duplica nada.
//
// O gerador é PURO quanto ao domínio: as respostas são calculadas pela MESMA
// função da ingestão (checklist.Compute), de modo que o modo bulk (COPY) e o
// caminho real (IngestBatch) produzem o mesmo result/hash para o mesmo
// checklist (aceite TestSeedUsesComputeParity).
package demo

import (
	"bytes"
	cryptorand "crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"math/rand/v2"
	"time"

	"github.com/google/uuid"

	"kxfleet/api/internal/checklist"
	genapi "kxfleet/api/internal/gen/api"
)

// Slugs e identidades fixas da demo (Parte 9, ETAPA 7).
const (
	PartnerSlug          = "hypercloud"
	PartnerName          = "Hypercloud Fleet"
	PartnerAdminEmail    = "admin@hypercloud.demo"
	PartnerAdminPassword = "Hypercloud#Demo2026"

	TenantTransnorte      = "transnorte"
	TenantTransnorteName  = "TransNorte Logística"
	TransnorteAdminEmail  = "admin@transnorte.demo"
	TransnortePassword    = "Transnorte#Demo2026"
	TransnorteTractors    = 700
	TransnorteTrailers    = 500
	TransnorteInspectors  = 60
	TransnorteManagers    = 12
	TransnorteCadenceDays = 1
	TransnorteSeedDays    = 180

	TenantLogsul      = "logsul"
	TenantLogsulName  = "LogSul Transportes"
	LogsulAdminEmail  = "admin@logsul.demo"
	LogsulPassword    = "Logsul#Demo2026"
	LogsulTractors    = 30
	LogsulTrailers    = 120
	LogsulInspectors  = 4
	LogsulManagers    = 2
	LogsulCadenceDays = 3

	// TemplateKind é o único template da demo (pre_trip, v1 publicada).
	TemplateKind = "pre_trip"

	// Taxas da Parte 9 (ETAPA 7).
	nokProbPerItem   = 0.017  // 1,7% por item (posições comuns)
	nokProbRareItem  = 0.0025 // posições raras (cabo de aço, pneus) — mantêm a proporção observada com ~1,7% médio
	nokProbHalfItem  = 0.009  // proteção EVA: duas posições somariam ~6% das NCs; o observado é 3,7%
	mondayNokFactor  = 1.2    // sazonalidade semanal: segunda +20% na taxa de NOK
	elevatedFactor   = 2.0    // 2 unidades dobram a taxa nas últimas 3 semanas
	elevatedWindowD  = 21
	seedCriticalRate = 0.003 // seed: 0,3% dos checklists com NOK crítico
	liveCriticalRate = 0.02  // injetor: 2% dos checklists com NOK crítico
	ncResolveFrac    = 0.80  // fração de NCs simples resolvidas no histórico
	criticalResolveD = 2     // dias para resolver NC crítica (histórico)

	blockedToday = 3 // veículos bloqueados hoje (forçados no último dia)

	// runSeed fixa o universo aleatório do seed: reexecutar gera exatamente
	// os mesmos checklists (ids v5 por conteúdo, respostas por rng derivado).
	runSeed = uint64(20261105)
)

// idNS é o namespace uuid v5 fixo de todos os ids determinísticos da demo.
var idNS = uuid.NewSHA1(uuid.NameSpaceURL, []byte("kxfleet://demo-seed"))

// demoID devolve o uuid v5 determinístico de um slug da demo.
func demoID(slug string) uuid.UUID { return uuid.NewSHA1(idNS, []byte(slug)) }

func tenantID(slug string) uuid.UUID       { return demoID("tenant/" + slug) }
func unitID(tenant, code string) uuid.UUID { return demoID("unit/" + tenant + "/" + code) }
func userID(tenant, role string, n int) uuid.UUID {
	return demoID(fmt.Sprintf("user/%s/%s-%03d", tenant, role, n))
}
func tenantAdminID(tenant string) uuid.UUID { return demoID("user/" + tenant + "/admin") }
func partnerAdminID() uuid.UUID             { return demoID("user/" + PartnerSlug + "/admin") }
func deviceID(user uuid.UUID) uuid.UUID     { return demoID("device/" + user.String()) }
func nccID(tenant, code string) uuid.UUID   { return demoID("ncc/" + tenant + "/" + code) }
func templateID(tenant string) uuid.UUID    { return demoID("template/" + tenant + "/" + TemplateKind) }
func templateVersionID(tenant string) uuid.UUID {
	return demoID("template/" + tenant + "/" + TemplateKind + "/v1")
}
func alertRuleID(tenant, typ string) uuid.UUID {
	return demoID("alert-rule/" + tenant + "/" + typ)
}

// ---- catálogo: categorias, template, unidades -------------------------------

// ncCategory descreve uma das 9 categorias de NC da distribuição observada
// (Parte 9: contra-golpe 117, borrachão 45, laudo de opacidade 31, proteção
// EVA 8, selo de vistoria 8, óleo 4, para-brisa 4, cabos de aço 1, pneus 1 —
// proporções relativas, total 219).
type ncCategory struct {
	Code  string
	Label string
	Group string
}

// demoNCCategories devolve as 9 categorias únicas do tenant.
func demoNCCategories(tenant string) []ncCategory {
	// o parâmetro participa do slug para ids distintos por tenant.
	_ = tenant
	return []ncCategory{
		{Code: "CONTRA_GOLPE", Label: "Contra-golpe", Group: "seguranca"},
		{Code: "BORRACHAO", Label: "Borrachão", Group: "estrutura"},
		{Code: "LAUDO_OPACIDADE", Label: "Laudo de opacidade", Group: "documentacao"},
		{Code: "PROT_EVA", Label: "Proteção EVA", Group: "estrutura"},
		{Code: "SELO_VISTORIA", Label: "Selo de vistoria", Group: "documentacao"},
		{Code: "OLEO", Label: "Óleo", Group: "mecanica"},
		{Code: "PARA_BRISA", Label: "Para-brisa", Group: "estrutura"},
		{Code: "CABOS_ACO", Label: "Cabo de aço", Group: "seguranca"},
		{Code: "PNEUS", Label: "Pneus", Group: "mecanica"},
	}
}

// catIDs resolve os códigos de categoria para os ids do tenant (formato que
// checklist.SchemaRules espera).
func catIDs(tenant string) map[string]string {
	out := map[string]string{}
	for _, c := range demoNCCategories(tenant) {
		out[c.Code] = nccID(tenant, c.Code).String()
	}
	return out
}

// tplItem é um item do template pre_trip.
type tplItem struct {
	code       string
	label      string
	typ        genapi.ItemType
	category   string // código da categoria de NC ("" = sem categoria)
	severity   string // "" herda medium (decisão #18)
	photo      bool   // photo_required_on_nok
	blocks     bool   // blocks_vehicle_on_nok
	alwaysOK   bool   // itens number/text não admitem nok
	naFraction float64
}

// tplSection é uma seção do template.
type tplSection struct {
	code  string
	label string
	items []tplItem
}

// demoTemplate: 6 seções / 38 itens cujas categorias reproduzem a
// distribuição observada — 35 posições comuns a 1,7%, 2 raras (cabo de aço,
// pneus) a 0,25% e 1 item number sem categoria. Esperado por checklist:
// ~46% dos checklists com ≥ 1 NOK e ~0,60 NC/checklist (spec: ≈48% / ≈0,6).
func demoTemplate() []tplSection {
	cg := func(code, label, sev string, photo bool) tplItem {
		return tplItem{code: code, label: label, typ: genapi.OkNok, category: "CONTRA_GOLPE", severity: sev, photo: photo}
	}
	return []tplSection{
		{code: "documentacao", label: "Documentação e selos", items: []tplItem{
			{code: "selo_vistoria_valido", label: "Selo de vistoria válido", typ: genapi.OkNok, category: "SELO_VISTORIA", severity: "high", photo: true},
			{code: "crlv_documentos", label: "CRLV e documentos do veículo", typ: genapi.OkNok, category: "LAUDO_OPACIDADE"},
			{code: "laudo_opacidade_valido", label: "Laudo de opacidade válido", typ: genapi.OkNok, category: "LAUDO_OPACIDADE", severity: "high"},
			{code: "tacografo_calibrado", label: "Tacógrafo calibrado", typ: genapi.OkNok, category: "LAUDO_OPACIDADE"},
			{code: "cartao_tacografo_motorista", label: "Cartão do motorista no tacógrafo", typ: genapi.OkNok, category: "LAUDO_OPACIDADE"},
			{code: "extintor_valido", label: "Extintor válido e carregado", typ: genapi.OkNok, category: "LAUDO_OPACIDADE"},
		}},
		{code: "contra_golpe_e_engate", label: "Contra-golpe e engate", items: []tplItem{
			{code: "contra_golpe_presente", label: "Contra-golpe presente", typ: genapi.OkNok, category: "CONTRA_GOLPE", severity: "critical", photo: true, blocks: true},
			{code: "contra_golpe_fixacao", label: "Fixação do contra-golpe", typ: genapi.OkNok, category: "CONTRA_GOLPE", severity: "high", photo: true},
			{code: "contra_golpe_integridade", label: "Integridade do contra-golpe", typ: genapi.OkNok, category: "CONTRA_GOLPE", severity: "high", photo: true},
			cg("trava_quinta_roda", "Trava da quinta roda", "high", false),
			{code: "cabo_de_aco_engate", label: "Cabo de aço do engate", typ: genapi.OkNok, category: "CABOS_ACO", severity: "critical", photo: true, blocks: true},
			cg("cabos_eletricos_engate", "Cabos elétricos do engate", "medium", false),
			cg("mangueiras_ar_freio", "Mangueiras do ar de freio", "high", false),
			cg("identificacao_engate", "Identificação do engate", "low", false),
		}},
		{code: "iluminacao_e_eletrica", label: "Iluminação e elétrica", items: []tplItem{
			cg("farois_baixo_alto", "Faróis baixo e alto", "high", false),
			cg("lanternas_traseiras", "Lanternas traseiras", "medium", false),
			cg("luz_freio", "Luz de freio", "high", false),
			cg("setas_pisca_alerta", "Setas e pisca-alerta", "medium", false),
		}},
		{code: "pneus_e_rodas", label: "Pneus e rodas", items: []tplItem{
			{code: "pneus_dianteiros", label: "Pneus dianteiros", typ: genapi.OkNok, category: "PNEUS", severity: "high", photo: true},
			cg("pneus_traseiros", "Pneus traseiros", "high", true),
			cg("estepe_suporte", "Estepe e suporte", "low", false),
			cg("porcas_roda", "Porcas de roda", "medium", false),
			cg("rodas_traseiras_duplas", "Rodas traseiras (duplas)", "medium", false),
		}},
		{code: "borrachao_estrutura_vazamentos", label: "Borrachão, estrutura e vazamentos", items: []tplItem{
			{code: "borrachao_dianteiro_esq", label: "Borrachão dianteiro esquerdo", typ: genapi.OkNok, category: "BORRACHAO", severity: "high", photo: true},
			{code: "borrachao_dianteiro_dir", label: "Borrachão dianteiro direito", typ: genapi.OkNok, category: "BORRACHAO", severity: "high", photo: true},
			{code: "borrachao_meio_esq", label: "Borrachão meio-esquerdo", typ: genapi.OkNok, category: "BORRACHAO"},
			{code: "borrachao_meio_dir", label: "Borrachão meio-direito", typ: genapi.OkNok, category: "BORRACHAO"},
			{code: "borrachao_traseiro_esq", label: "Borrachão traseiro esquerdo", typ: genapi.OkNok, category: "BORRACHAO", severity: "high", photo: true},
			{code: "borrachao_traseiro_dir", label: "Borrachão traseiro direito", typ: genapi.OkNok, category: "BORRACHAO", severity: "high", photo: true},
			{code: "extensao_borrachao", label: "Extensão traseira do borrachão", typ: genapi.OkNok, category: "BORRACHAO"},
			{code: "vazamento_oleo_motor", label: "Vazamento de óleo no motor", typ: genapi.OkNok, category: "OLEO", severity: "high", photo: true},
			{code: "nivel_oleo_motor", label: "Nível de óleo do motor", typ: genapi.Number, alwaysOK: true},
			{code: "para_brisa_integridade", label: "Integridade do para-brisa", typ: genapi.OkNok, category: "PARA_BRISA", severity: "high", photo: true},
		}},
		{code: "cabine_e_observacoes", label: "Cabine e observações", items: []tplItem{
			{code: "protecao_eva_escada", label: "Proteção EVA da escada", typ: genapi.OkNok, category: "PROT_EVA", photo: true},
			{code: "protecao_eva_cabine", label: "Proteção EVA da cabine", typ: genapi.OkNok, category: "PROT_EVA", photo: true},
			cg("espelho_retrovisor_esq", "Retrovisor esquerdo", "medium", false),
			cg("espelho_retrovisor_dir", "Retrovisor direito", "medium", false),
			{code: "observacoes_gerais", label: "Observações gerais", typ: genapi.OkNokNa, category: "CONTRA_GOLPE", naFraction: 0.15},
		}},
	}
}

// templateSchema serializa o template no formato do schema da versão
// (Parte 8.3) — é o jsonb gravado em checklist_template_versions.
func templateSchema() map[string]any {
	sections := []any{}
	for _, sec := range demoTemplate() {
		items := []any{}
		for _, it := range sec.items {
			m := map[string]any{"code": it.code, "label": it.label, "type": string(it.typ)}
			if it.severity != "" {
				m["severity"] = it.severity
			}
			if it.category != "" {
				m["nc_category_code"] = it.category
			}
			if it.photo {
				m["photo_required_on_nok"] = true
			}
			if it.blocks {
				m["blocks_vehicle_on_nok"] = true
			}
			items = append(items, m)
		}
		sections = append(sections, map[string]any{"code": sec.code, "label": sec.label, "items": items})
	}
	return map[string]any{"sections": sections}
}

// templateSchemaJSON devolve o schema serializado (gravado na versão e usado
// por checklist.SchemaRules no gerador). O mapa é montado de literais: o
// marshal não falha; o panic está no main do processo se algo mudar.
func templateSchemaJSON() []byte {
	raw, err := json.Marshal(templateSchema())
	if err != nil {
		panic("demo: schema do template: " + err.Error())
	}
	return raw
}

// demoUnit é uma unidade da demo.
type demoUnit struct {
	Code, Name string
	Lat, Lng   float64
}

// demoUnits: 8 unidades da transnorte (nomes reais de cidades, Parte 9) + 2
// do logsul. Índices 1 e 4 da transnorte são as unidades com taxa dobrada.
func demoUnits(tenant string) []demoUnit {
	if tenant == TenantLogsul {
		return []demoUnit{
			{Code: "CTB", Name: "Curitiba/PR", Lat: -25.4284, Lng: -49.2733},
			{Code: "POA", Name: "Porto Alegre/RS", Lat: -30.0346, Lng: -51.2177},
		}
	}
	return []demoUnit{
		{Code: "GOI", Name: "Goiana/PE", Lat: -7.5606, Lng: -35.0027},
		{Code: "IGR", Name: "Igarapé/MG", Lat: -20.0703, Lng: -44.3006}, // elevada
		{Code: "BET", Name: "Betim/MG", Lat: -19.9678, Lng: -44.1983},
		{Code: "SBO", Name: "São Bernardo do Campo/SP", Lat: -23.6914, Lng: -46.5646},
		{Code: "GRV", Name: "Gravataí/RS", Lat: -29.9433, Lng: -50.9922}, // elevada
		{Code: "ANC", Name: "Anchieta/ES", Lat: -20.8050, Lng: -40.6433},
		{Code: "ARA", Name: "Araquari/SC", Lat: -26.3694, Lng: -48.8198},
		{Code: "PCD", Name: "Pátio Central/DF", Lat: -15.7942, Lng: -47.8822},
	}
}

// isElevatedUnit reporta se a unidade (índice na lista demoUnits do tenant)
// tem a taxa de NOK dobrada nas últimas 3 semanas.
func isElevatedUnit(tenant string, unitIndex int) bool {
	return tenant == TenantTransnorte && (unitIndex == 1 || unitIndex == 4)
}

// ---- veículos e pessoas ------------------------------------------------------

var plateLetters = []rune("BCDFGHJKLMNPQRSTVWXZ")

// mercosulPlate gera uma placa Mercosul válida e determinística (rng).
func mercosulPlate(rng *rand.Rand) string {
	l := func() rune { return plateLetters[rng.IntN(len(plateLetters))] }
	return fmt.Sprintf("%c%c%c%d%c%02d", l(), l(), l(), rng.IntN(10), l(), rng.IntN(100))
}

type vehicleModel struct{ brand, model string }

var tractorModels = []vehicleModel{
	{"Scania", "R 450"}, {"Scania", "R 500"}, {"Volvo", "FH 460"}, {"Volvo", "FH 500"},
	{"Mercedes-Benz", "Actros 2651"}, {"Iveco", "Hi-Way 600"}, {"DAF", "XF 530"},
}

var trailerModels = []vehicleModel{
	{"Randon", "SR BA"}, {"Randon", "LS Graneleiro"}, {"Facchini", "SR2E"}, {"Librelato", "LS"},
}

var firstNames = []string{
	"Carlos", "Ana", "João", "Maria", "Pedro", "Fernanda", "Ricardo", "Juliana",
	"Marcos", "Patrícia", "Antônio", "Camila", "Paulo", "Bruna", "Diego", "Aline",
	"Fabio", "Renata", "Gustavo", "Tatiane", "Leonardo", "Vanessa", "Rodrigo", "Simone",
	"André", "Daniela", "Felipe", "Roberta", "Thiago", "Priscila", "Eduardo", "Márcia",
	"Rafael", "Eliane", "Bruno", "Sandra", "Marcelo", "Viviane", "Sérgio", "Cristiane",
	"Alexandre", "Gisele", "Fernando", "Adriana", "Vinícius", "Letícia", "Hugo", "Beatriz",
	"Caio", "Larissa", "Douglas", "Monica", "Igor", "Rosana", "Éverton", "Sueli",
	"Wesley", "Karina", "Márcio", "Tereza", "Nilson", "Ângela", "Otávio", "Regina",
	"Samuel", "Débora", "Luciano", "Helena", "Vitor", "Norma", "Ivan", "Cláudia",
}

var lastNames = []string{
	"Menezes", "Ribeiro", "Souza", "Oliveira", "Santos", "Ferreira", "Almeida", "Costa",
	"Rodrigues", "Nascimento", "Lima", "Araújo", "Barros", "Cardoso", "Teixeira", "Moreira",
	"Correia", "Vieira", "Monteiro", "Dias", "Castro", "Freitas", "Rocha", "Machado",
	"Neves", "Campos", "Farias", "Peixoto", "Fonseca", "Queiroz", "Simões", "Moraes",
	"Batista", "Xavier", "Cavalcanti", "Tavares", "Britto", "Sales", "Rezende", "Guedes",
}

// personName monta um nome brasileiro determinístico (índice global).
func personName(idx int) string {
	return firstNames[idx%len(firstNames)] + " " +
		lastNames[(idx/len(firstNames))%len(lastNames)]
}

// ---- RNG determinístico por checklist ----------------------------------------

// streamSeed deriva uma seed estável de um checklist: o mesmo (seed, tenant,
// veículo, dia) gera o mesmo checklist em qualquer execução.
func streamSeed(seed uint64, parts ...string) uint64 {
	h := sha256.New()
	var b [8]byte
	binary.LittleEndian.PutUint64(b[:], seed)
	_, _ = h.Write(b[:])
	for _, p := range parts {
		_, _ = h.Write([]byte(p))
		_, _ = h.Write([]byte{0})
	}
	return binary.LittleEndian.Uint64(h.Sum(nil))
}

func newStream(seed uint64, parts ...string) *rand.Rand {
	return rand.New(rand.NewPCG(streamSeed(seed, parts...), 0x9E3779B97F4A7C15))
}

// ---- geração de um checklist --------------------------------------------------

// Vehicle é a referência mínima de um veículo no gerador.
type Vehicle struct {
	ID         uuid.UUID
	UnitID     uuid.UUID
	Plate      string
	UnitIndex  int
	OdometerKm int
	Lat, Lng   float64
}

// Inspector é um inspetor com seu device (para o caminho real).
type Inspector struct {
	UserID   uuid.UUID
	DeviceID uuid.UUID
	UnitID   uuid.UUID // unidade do escopo do membership
}

// plannedVehicle é um veículo vinculado ao checklist.
type plannedVehicle struct {
	ID   uuid.UUID
	Role string // primary | trailer
}

// plannedItem é a resposta decidida para um item do template.
type plannedItem struct {
	SectionCode string
	ItemCode    string
	Answer      genapi.Answer
	ValueNumber *float32
	ValueText   *string
	Severity    string // preenchido quando nok
	NcCategory  string // código da categoria ("" = sem / na)
	Photo       bool   // photo_required_on_nok
	Blocks      bool
}

// plannedPhoto é uma foto declarada no checklist.
type plannedPhoto struct {
	ItemCode *string
	SHA256   string
	Bytes    int
	Content  string // image/jpeg
	Data     []byte // preenchido só quando PhotoBytes=true (caminho real)
}

// checklistPlan carrega tudo o que o gerador decide sobre UM checklist. As
// linhas de banco do modo bulk derivam SEMPRE deste plano — bulk e caminho
// real compartilham as mesmas respostas, result e payload_hash.
type checklistPlan struct {
	TenantID      uuid.UUID
	VersionID     uuid.UUID
	UnitID        uuid.UUID
	ChecklistID   uuid.UUID // v5 derivado do client_id (determinístico)
	ClientID      uuid.UUID // v5 determinístico: tenant/veículo/dia
	Inspector     Inspector
	Vehicles      []plannedVehicle // [0]=primary tractor, [1]=trailer
	CompletedAt   time.Time
	StartedAt     time.Time
	Items         []plannedItem
	Photos        []plannedPhoto
	Result        string
	NOKCount      int
	DaysSincePrev int32 // 0 = primeiro checklist do veículo (NULL)
	OdometerKm    int
}

// nokProbability devolve a probabilidade de NOK do item naquele dia/unidade.
// Os dois itens bloqueantes (contra-golpe, cabo de aço) têm taxa natural 0:
// o 0,3% de NOK crítico observado é o forçado pelo gerador — senão os
// críticos naturais dos últimos 7 dias (caminho real) bloqueariam veículos
// sem destrave e o "3 bloqueados hoje" viraria dezenas (decisão #35).
func nokProbability(it tplItem, completedAt time.Time, tenant string, unitIndex int) float64 {
	p := nokProbPerItem
	switch it.code {
	case "contra_golpe_presente", "cabo_de_aco_engate":
		p = 0
	case "pneus_dianteiros":
		p = nokProbRareItem
	case "protecao_eva_escada", "protecao_eva_cabine":
		p = nokProbHalfItem
	}
	if completedAt.Weekday() == time.Monday {
		p *= mondayNokFactor
	}
	if isElevatedUnit(tenant, unitIndex) &&
		completedAt.After(time.Now().AddDate(0, 0, -elevatedWindowD)) {
		p *= elevatedFactor
	}
	return p
}

// GenerateOptions parametriza a geração de um checklist.
type GenerateOptions struct {
	Tenant        string
	TenantID      uuid.UUID
	VersionID     uuid.UUID
	UnitIndex     int
	Tractor       Vehicle
	Trailer       *Vehicle // nil = sem carreta
	Inspector     Inspector
	DaysAgo       int     // 0 = hoje
	CadenceDays   int     // dias desde o checklist anterior (0 = primeiro)
	ForceCritical bool    // força NOK crítico (veículos bloqueados hoje)
	CriticalRate  float64 // zero = taxa do seed (0,3%); live injeta 2%
	PhotoBytes    bool    // gera os bytes JPEG das fotos (caminho real)
	Random        bool    // true = rng não determinístico (injetor ao vivo)
	Now           time.Time
}

// Generate monta o plano de um checklist: sorteia as respostas com as taxas
// da Parte 9 e calcula result/NCs com checklist.Compute — a MESMA função
// pura da ingestão (paridade bulk × caminho real).
func Generate(opts GenerateOptions) (*checklistPlan, error) {
	seed := runSeed
	if opts.Random {
		var b [8]byte
		if _, err := cryptorand.Read(b[:]); err != nil {
			return nil, fmt.Errorf("demo: seed aleatória: %w", err)
		}
		seed = binary.LittleEndian.Uint64(b[:]) ^ uint64(opts.Now.UnixNano())
	}
	rng := newStream(seed, opts.Tenant, opts.Tractor.ID.String(), dayKey(opts.DaysAgo, opts.Now))

	day := opts.Now.AddDate(0, 0, -opts.DaysAgo).In(time.UTC)
	// pré-viagem: janela da manhã (08:40–11:50 UTC = 05:40–08:50 BRT).
	completedAt := time.Date(day.Year(), day.Month(), day.Day(),
		8, 40+rng.IntN(190), rng.IntN(60), 0, time.UTC)
	startedAt := completedAt.Add(-time.Duration(6+rng.IntN(12)) * time.Minute)

	clientID := demoID(fmt.Sprintf("checklist/%s/%s/%s", opts.Tenant, opts.Tractor.ID, dayKey(opts.DaysAgo, opts.Now)))
	if opts.Random {
		// injetor ao vivo: vários checklists do mesmo veículo no mesmo dia —
		// client_id único por submissão (idempotência do sync é por client_id).
		var err error
		clientID, err = uuid.NewV7()
		if err != nil {
			return nil, fmt.Errorf("demo: client_id do injetor: %w", err)
		}
	}
	p := &checklistPlan{
		TenantID:    opts.TenantID,
		VersionID:   opts.VersionID,
		UnitID:      opts.Tractor.UnitID,
		ChecklistID: demoID("checklist-row/" + clientID.String()),
		ClientID:    clientID,
		Inspector:   opts.Inspector,
		CompletedAt: completedAt,
		StartedAt:   startedAt,
		Vehicles: []plannedVehicle{
			{ID: opts.Tractor.ID, Role: "primary"},
		},
		DaysSincePrev: int32(opts.CadenceDays),
		OdometerKm:    opts.Tractor.OdometerKm + opts.DaysAgo*280 + rng.IntN(140),
	}
	if opts.Trailer != nil {
		p.Vehicles = append(p.Vehicles, plannedVehicle{ID: opts.Trailer.ID, Role: "trailer"})
	}

	// respostas por item, com as taxas ajustadas por dia da semana e unidade
	for _, sec := range demoTemplate() {
		for _, it := range sec.items {
			pi := plannedItem{
				SectionCode: sec.code,
				ItemCode:    it.code,
				Answer:      genapi.Ok,
				NcCategory:  it.category,
				Photo:       it.photo,
				Blocks:      it.blocks,
			}
			switch {
			case it.alwaysOK && it.typ == genapi.Number:
				v := float32(78 + rng.IntN(22))
				pi.ValueNumber = &v
			case it.alwaysOK:
				t := "Sem observações"
				pi.ValueText = &t
			case it.naFraction > 0 && rng.Float64() < it.naFraction:
				pi.Answer = genapi.Na
				pi.NcCategory = ""
			case rng.Float64() < nokProbability(it, completedAt, opts.Tenant, opts.UnitIndex):
				pi.Answer = genapi.Nok
				pi.Severity = it.severity
				if pi.Severity == "" {
					pi.Severity = "medium"
				}
			}
			p.Items = append(p.Items, pi)
		}
	}

	// A taxa é por modo: 0,3% no seed e 2% no injetor. ForceCritical sempre
	// prevalece para os três bloqueios explícitos de hoje.
	criticalRate := opts.CriticalRate
	if criticalRate <= 0 {
		criticalRate = seedCriticalRate
	}
	if !p.hasCriticalNOK() && (opts.ForceCritical || rng.Float64() < criticalRate) {
		p.forceCriticalNOK(rng)
	}

	// fotos: uma por item nok com photo_required, completando com itens nok
	// até 4 por checklist com NOK (Parte 9); bytes só no caminho real.
	nokItems := p.nokItems()
	if len(nokItems) > 0 {
		count := 0
		for i := range p.Items {
			if p.Items[i].Answer == genapi.Nok && p.Items[i].Photo {
				code := p.Items[i].ItemCode
				p.Photos = append(p.Photos, plannedPhoto{ItemCode: &code, Content: "image/jpeg"})
				count++
			}
		}
		for count < 4 && count < len(nokItems) {
			code := nokItems[count]
			p.Photos = append(p.Photos, plannedPhoto{ItemCode: &code, Content: "image/jpeg"})
			count++
		}
		for i := range p.Photos {
			if opts.PhotoBytes {
				p.Photos[i].Data = synthJPEG(rng, p.ClientID, i)
				p.Photos[i].Bytes = len(p.Photos[i].Data)
				sum := sha256.Sum256(p.Photos[i].Data)
				p.Photos[i].SHA256 = hex.EncodeToString(sum[:])
			} else {
				// bulk: hash determinístico estável, sem codificar JPEG (a
				// foto em si não é persistida no histórico bulk)
				sum := sha256.Sum256([]byte(fmt.Sprintf("photo/%s/%d", p.ClientID, i)))
				p.Photos[i].SHA256 = hex.EncodeToString(sum[:])
				p.Photos[i].Bytes = 42000 + int(rng.IntN(20000))
			}
		}
	}

	// result e NCs com a função pura da ingestão (paridade de comportamento)
	rules, err := checklist.SchemaRules(templateSchemaJSON(), catIDs(opts.Tenant))
	if err != nil {
		return nil, fmt.Errorf("demo: regras do template: %w", err)
	}
	result, _, err := checklist.Compute(rules, p.syncItems(), p.syncPhotos())
	if err != nil {
		return nil, fmt.Errorf("demo: compute do checklist gerado: %w", err)
	}
	p.Result = result
	for _, it := range p.Items {
		if it.Answer == genapi.Nok {
			p.NOKCount++
		}
	}
	return p, nil
}

// dayKey é a chave estável de um dia (para ids determinísticos).
func dayKey(daysAgo int, now time.Time) string {
	return now.AddDate(0, 0, -daysAgo).In(time.UTC).Format("2006-01-02")
}

func (p *checklistPlan) hasCriticalNOK() bool {
	for _, it := range p.Items {
		if it.Answer == genapi.Nok && it.Severity == "critical" {
			return true
		}
	}
	return false
}

// forceCriticalNOK marca um item crítico (contra-golpe ou cabo de aço) como
// nok — emula o 0,3% de NOK crítico observado.
func (p *checklistPlan) forceCriticalNOK(rng *rand.Rand) {
	code := "contra_golpe_presente"
	if rng.IntN(4) == 0 {
		code = "cabo_de_aco_engate"
	}
	for i := range p.Items {
		if p.Items[i].ItemCode == code {
			p.Items[i].Answer = genapi.Nok
			p.Items[i].Severity = "critical"
			return
		}
	}
}

func (p *checklistPlan) nokItems() []string {
	var out []string
	for _, it := range p.Items {
		if it.Answer == genapi.Nok {
			out = append(out, it.ItemCode)
		}
	}
	return out
}

// syncItems converte as respostas no formato do sync (cliente mobile).
func (p *checklistPlan) syncItems() []genapi.SyncItem {
	out := make([]genapi.SyncItem, 0, len(p.Items))
	for _, it := range p.Items {
		out = append(out, genapi.SyncItem{
			SectionCode: it.SectionCode,
			ItemCode:    it.ItemCode,
			Answer:      it.Answer,
			ValueNumber: it.ValueNumber,
			ValueText:   it.ValueText,
		})
	}
	return out
}

// syncPhotos converte as fotos declaradas no formato do sync.
func (p *checklistPlan) syncPhotos() []genapi.SyncPhoto {
	out := make([]genapi.SyncPhoto, 0, len(p.Photos))
	for i, ph := range p.Photos {
		out = append(out, genapi.SyncPhoto{
			ClientPhotoId: demoID(fmt.Sprintf("photo/%s/%d", p.ClientID, i)),
			ItemCode:      ph.ItemCode,
			Sha256:        ph.SHA256,
			Bytes:         ph.Bytes,
			ContentType:   genapi.PhotoContentTypeImagejpeg,
		})
	}
	return out
}

// PayloadMap monta o mapa canônico do checklist (o que o cliente mobile
// enviaria) — alimenta checklist.PayloadHash nos dois caminhos.
func (p *checklistPlan) PayloadMap() map[string]any {
	vehicles := make([]any, 0, len(p.Vehicles))
	for _, v := range p.Vehicles {
		vehicles = append(vehicles, map[string]any{"vehicle_id": v.ID.String(), "role": v.Role})
	}
	items := make([]any, 0, len(p.Items))
	for _, it := range p.Items {
		m := map[string]any{
			"section_code": it.SectionCode,
			"item_code":    it.ItemCode,
			"answer":       string(it.Answer),
		}
		if it.ValueNumber != nil {
			m["value_number"] = *it.ValueNumber
		}
		if it.ValueText != nil {
			m["value_text"] = *it.ValueText
		}
		items = append(items, m)
	}
	m := map[string]any{
		"client_id":           p.ClientID.String(),
		"template_version_id": p.VersionID.String(),
		"vehicles":            vehicles,
		"started_at":          p.StartedAt.UTC().Format(time.RFC3339),
		"completed_at":        p.CompletedAt.UTC().Format(time.RFC3339),
		"items":               items,
	}
	if len(p.Photos) > 0 {
		photos := make([]any, 0, len(p.Photos))
		for i, ph := range p.Photos {
			pm := map[string]any{
				"client_photo_id": demoID(fmt.Sprintf("photo/%s/%d", p.ClientID, i)).String(),
				"sha256":          ph.SHA256,
				"bytes":           ph.Bytes,
				"content_type":    ph.Content,
			}
			if ph.ItemCode != nil {
				pm["item_code"] = *ph.ItemCode
			}
			photos = append(photos, pm)
		}
		m["photos"] = photos
	}
	if p.OdometerKm > 0 {
		m["odometer_km"] = p.OdometerKm
	}
	return m
}

// PayloadHash calcula o payload_hash JCS/SHA-256 do plano (Parte 8.3).
func (p *checklistPlan) PayloadHash() ([32]byte, error) {
	return checklist.PayloadHash(p.PayloadMap())
}

// SyncRequest monta o SyncChecklist do caminho real (IngestBatch).
func (p *checklistPlan) SyncRequest(hash [32]byte) genapi.SyncChecklist {
	photos := p.syncPhotos()
	sync := genapi.SyncChecklist{
		ClientId:          p.ClientID,
		TemplateVersionId: p.VersionID,
		StartedAt:         p.StartedAt.UTC(),
		CompletedAt:       p.CompletedAt.UTC(),
		Items:             p.syncItems(),
		PayloadHash:       hex.EncodeToString(hash[:]),
		Vehicles:          p.syncVehicles(),
	}
	if len(photos) > 0 {
		sync.Photos = &photos
	}
	if p.OdometerKm > 0 {
		o := p.OdometerKm
		sync.OdometerKm = &o
	}
	return sync
}

func (p *checklistPlan) syncVehicles() []genapi.SyncVehicle {
	out := make([]genapi.SyncVehicle, 0, len(p.Vehicles))
	for _, v := range p.Vehicles {
		out = append(out, genapi.SyncVehicle{
			VehicleId: v.ID,
			Role:      genapi.VehicleRole(v.Role),
		})
	}
	return out
}

// synthJPEG gera uma foto JPEG sintética (gradiente + ruído leve,
// determinístico por cliente/seq) — o suficiente para presign/confirm real
// sem peso de armazenamento.
func synthJPEG(rng *rand.Rand, clientID uuid.UUID, seq int) []byte {
	const w, h = 640, 480
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	base := int(rng.Uint64() % 160)
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			v := uint8((base + x/8 + y/16 + int(rng.Uint64()%24)) % 256)
			g := uint8((int(v) + 40) % 256)
			img.SetRGBA(x, y, color.RGBA{R: v, G: g, B: uint8((base/2 + y/32) % 256), A: 255})
		}
	}
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 70}); err != nil {
		// image/jpeg sobre image.RGBA não falha.
		panic("demo: jpeg: " + err.Error())
	}
	return buf.Bytes()
}
