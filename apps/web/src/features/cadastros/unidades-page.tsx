import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { Building2, Layers, MapPin, Pencil, Plus, Search, ShieldCheck } from "lucide-react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from "ui";
import { ApiError, api } from "../../lib/api";
import {
  BR_STATES,
  formatUnitAddress,
  parseUnitAddress,
  validateCnpj,
  validateUnitAddressParts,
} from "../../lib/br-validators";
import { OpsHttpError, opsApi, type Department as OrgDepartment, type Sector as OrgSector } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import {
  EnterpriseExcelGrid,
  type EnterpriseExcelGridColumn,
} from "../shared/enterprise-excel-grid";
import { friendlyError } from "../shared/errors";
import { MISSING_VALUE } from "../shared/labels";
import { notify } from "../shared/notify";
import { ErrorState, PageHeader } from "../shared/states";

type Unit = Schema["Unit"];

interface UnitForm {
  name: string;
  code: string;
  city: string;
  state: string;
  timezone: string;
}

interface HierarchyRow {
  id: string;
  companyName: string;
  cnpj: string;
  holdingName: string;
  departmentName: string;
  departmentCode: string;
  sectorName: string;
  sectorCode: string;
  unitName: string;
  o365SecurityGroup: string;
  managerName: string;
  lgpdClearance: string;
  riskLevel: string;
}

/** Fusos oferecidos ao cadastrar uma filial (o valor gravado continua sendo o código do fuso). */
const TIMEZONE_OPTIONS: { value: string; label: string }[] = [
  { value: "America/Sao_Paulo", label: "Brasília (UTC-3)" },
  { value: "America/Noronha", label: "Fernando de Noronha (UTC-2)" },
  { value: "America/Manaus", label: "Manaus (UTC-4)" },
  { value: "America/Cuiaba", label: "Cuiabá (UTC-4)" },
  { value: "America/Campo_Grande", label: "Campo Grande (UTC-4)" },
  { value: "America/Porto_Velho", label: "Porto Velho (UTC-4)" },
  { value: "America/Rio_Branco", label: "Rio Branco (UTC-5)" },
];
function timezoneLabel(value: string): string {
  return TIMEZONE_OPTIONS.find((option) => option.value === value)?.label ?? value;
}

const NO_UF = "none";

function cadastroErrorMessage(error: unknown, fallback: string): string {
  if (
    error instanceof OpsHttpError &&
    [400, 403, 404, 409, 422].includes(error.status) &&
    error.message.trim() !== "" &&
    !/^HTTP \d+$/.test(error.message) &&
    !error.message.startsWith("ops:")
  ) {
    return error.message;
  }
  if (error instanceof OpsHttpError) {
    return friendlyError(new ApiError(error.status), { fallback });
  }
  return friendlyError(error, { fallback, keepDetail: true });
}

const initialUnitForm: UnitForm = {
  name: "",
  code: "",
  city: "",
  state: "",
  timezone: "America/Sao_Paulo",
};

export function UnidadesPage() {
  const queryClient = useQueryClient();
  const { tenantId } = useBusinessContext();

  const [activeTab, setActiveTab] = useState<
    "hierarquia" | "empresas" | "departamentos" | "setores" | "unidades"
  >("unidades");

  const [term, setTerm] = useState("");
  const [openUnitModal, setOpenUnitModal] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Unit>();
  const [unitForm, setUnitForm] = useState<UnitForm>(initialUnitForm);

  // Company creation state (só os campos que a API grava)
  const [companyForm, setCompanyForm] = useState({
    name: "",
    cnpj: "",
    tradeName: "",
  });
  const [companyMoreOpen, setCompanyMoreOpen] = useState(false);

  // Department creation state
  const [deptForm, setDeptForm] = useState({
    companyId: "",
    name: "",
    code: "",
    o365SecurityGroup: "",
    managerName: "",
    lgpdClearance: true,
  });

  // Sector creation state
  const [sectorForm, setSectorForm] = useState({
    departmentId: "",
    unitId: "",
    supervisorName: "",
    name: "",
    code: "",
    requiresDualSignOff: false,
    riskLevel: "Médio" as "Alto" | "Médio" | "Baixo",
  });

  const queryUnits = useInfiniteQuery({
    queryKey: ["units", tenantId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      unwrap(api.GET("/units", { params: { query: { cursor: pageParam, limit: 100 } } })),
    getNextPageParam: (lastPage) => lastPage.next_cursor ?? undefined,
  });

  const saveUnit = useMutation({
    mutationFn: (input: UnitForm) => {
      const address = formatUnitAddress(input.city, input.state);
      const body = {
        name: input.name.trim(),
        code: input.code.trim().toUpperCase(),
        ...(address ? { address } : {}),
        timezone: input.timezone.trim(),
      };
      if (editingUnit) {
        return unwrap(
          api.PATCH("/units/{id}", { params: { path: { id: editingUnit.id } }, body }),
        );
      }
      return unwrap(api.POST("/units", { body }));
    },
    onSuccess: (_, input) => {
      notify.success(editingUnit ? `Filial ${input.name.trim()} atualizada.` : `Filial ${input.name.trim()} criada.`);
      setOpenUnitModal(false);
      setEditingUnit(undefined);
      setUnitForm(initialUnitForm);
      void queryClient.invalidateQueries({ queryKey: ["units"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (error) => notify.errorText(cadastroErrorMessage(error, "Não foi possível salvar a filial.")),
  });

  const openCreateUnit = () => {
    setEditingUnit(undefined);
    setUnitForm(initialUnitForm);
    setOpenUnitModal(true);
  };

  const openEditUnit = (unit: Unit) => {
    const { city, state } = parseUnitAddress(unit.address);
    setEditingUnit(unit);
    setUnitForm({
      name: unit.name,
      code: unit.code,
      city,
      state,
      timezone: unit.timezone,
    });
    setOpenUnitModal(true);
  };

  const submitUnit = (event: FormEvent) => {
    event.preventDefault();
    if (unitForm.name.trim().length < 2) {
      notify.errorText("Informe o nome da filial (pelo menos 2 caracteres).");
      return;
    }
    if (unitForm.code.trim().length < 2) {
      notify.errorText("Informe o código da filial (pelo menos 2 caracteres).");
      return;
    }
    const addressRequired = !editingUnit || Boolean((editingUnit.address ?? "").trim());
    const addressProblem = validateUnitAddressParts(unitForm.city, unitForm.state, {
      required: addressRequired,
    });
    if (addressProblem) {
      notify.errorText(addressProblem);
      return;
    }
    saveUnit.mutate(unitForm);
  };

  // Empresas, departamentos e setores agora vêm do servidor (migration 0029).
  // Antes saíam de um estado de navegador semeado com uma organização inteira
  // fabricada, e a criação inventava gestor, centro de custo e frota ativa.
  const orgQuery = useQuery({ queryKey: ["org"], queryFn: () => opsApi.listOrg() });
  const companies = orgQuery.data?.companies ?? [];
  const departments = (orgQuery.data?.departments ?? []).map((d: OrgDepartment) => ({
    ...d, companyId: d.company_id ?? "", managerName: d.manager_name,
    entraGroupName: d.entra_group_name, canRevealConfidential: d.can_reveal_confidential,
    companyName: d.company_name,
  }));
  const sectors = (orgQuery.data?.sectors ?? []).map((sec: OrgSector) => ({
    ...sec, departmentId: sec.department_id ?? "", departmentName: sec.department_name,
    unitName: sec.unit_name, supervisorName: sec.supervisor_name, slaMinutes: sec.sla_minutes,
  }));
  const invalidateOrg = () => queryClient.invalidateQueries({ queryKey: ["org"] });
  const createCompany = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createCompany>[0]) => opsApi.createCompany(payload),
    onSuccess: (company) => { void invalidateOrg(); setCompanyForm((prev) => ({ ...prev, name: "", cnpj: "" })); notify.success(`Empresa ${company.name} cadastrada.`); },
    onError: (error) => notify.errorText(cadastroErrorMessage(error, "Não foi possível cadastrar a empresa.")),
  });
  const createDepartment = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createDepartment>[0]) => opsApi.createDepartment(payload),
    onSuccess: (dept) => { void invalidateOrg(); setDeptForm((prev) => ({ ...prev, name: "", code: "", managerName: "" })); notify.success(`Departamento ${dept.name} cadastrado.`); },
    onError: (error) => notify.errorText(cadastroErrorMessage(error, "Não foi possível cadastrar o departamento.")),
  });
  const createSector = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createSector>[0]) => opsApi.createSector(payload),
    onSuccess: (sector) => { void invalidateOrg(); setSectorForm((prev) => ({ ...prev, name: "", code: "" })); notify.success(`Setor ${sector.name} cadastrado.`); },
    onError: (error) => notify.errorText(cadastroErrorMessage(error, "Não foi possível cadastrar o setor.")),
  });

  const handleCreateCompany = (e: FormEvent) => {
    e.preventDefault();
    if (!companyForm.name.trim()) {
      notify.errorText("Informe o nome da empresa.");
      return;
    }
    const cnpjProblem = validateCnpj(companyForm.cnpj, { required: true });
    if (cnpjProblem) {
      notify.errorText(cnpjProblem);
      return;
    }
    createCompany.mutate({
      name: companyForm.name.trim(),
      trade_name: companyForm.tradeName.trim(),
      cnpj: companyForm.cnpj.trim(),
    });
  };

  const handleCreateDepartment = (e: FormEvent) => {
    e.preventDefault();
    if (!deptForm.name.trim() || !deptForm.code.trim()) return;
    createDepartment.mutate({
      company_id: deptForm.companyId || undefined,
      code: deptForm.code.trim().toUpperCase(),
      name: deptForm.name.trim(),
      manager_name: deptForm.managerName.trim(),
      entra_group_name: deptForm.o365SecurityGroup.trim().toUpperCase(),
      can_reveal_confidential: deptForm.lgpdClearance,
    });
  };

  const handleCreateSector = (e: FormEvent) => {
    e.preventDefault();
    if (!sectorForm.name.trim() || !sectorForm.code.trim()) return;
    createSector.mutate({
      department_id: sectorForm.departmentId || undefined,
      unit_id: sectorForm.unitId || undefined,
      code: sectorForm.code.trim().toUpperCase(),
      name: sectorForm.name.trim(),
      supervisor_name: sectorForm.supervisorName?.trim() ?? "",
      sla_minutes: sectorForm.riskLevel === "Alto" ? 15 : 30,
    });
  };

  const units = queryUnits.data?.pages.flatMap((page) => page.items) ?? [];
  const normalizedTerm = term.trim().toLocaleLowerCase("pt-BR");
  const filteredUnits = units.filter(
    (unit) =>
      !normalizedTerm ||
      [unit.name, unit.code, unit.address ?? "", unit.timezone].some((value) =>
        value.toLocaleLowerCase("pt-BR").includes(normalizedTerm),
      ),
  );

  const hierarchyRows: HierarchyRow[] = sectors.map((sector) => {
    const dept = departments.find((d) => d.id === sector.departmentId);
    const comp = companies.find((c) => c.id === dept?.companyId);
    return {
      id: sector.id,
      companyName: comp?.name ?? "",
      cnpj: comp?.cnpj ?? "",
      holdingName: comp?.trade_name ?? "",
      departmentName: dept?.name ?? sector.departmentName,
      departmentCode: dept?.code ?? "",
      sectorName: sector.name,
      sectorCode: sector.code,
      unitName: sector.unitName,
      o365SecurityGroup: dept?.entraGroupName ?? "",
      managerName: dept?.managerName ?? sector.supervisorName,
      lgpdClearance: dept?.canRevealConfidential ? "Sim" : "Não",
      riskLevel: sector.slaMinutes <= 15 ? "Alta" : sector.slaMinutes <= 30 ? "Média" : "Baixa",
    };
  });

  const hierarchyColumns: EnterpriseExcelGridColumn<HierarchyRow>[] = [
    { key: "companyName", label: "Empresa", getValue: (r) => r.companyName },
    { key: "cnpj", label: "CNPJ", getValue: (r) => r.cnpj },
    { key: "departmentName", label: "Departamento", getValue: (r) => r.departmentName },
    { key: "sectorName", label: "Setor", getValue: (r) => `${r.sectorName} (${r.sectorCode})` },
    { key: "unitName", label: "Filial", getValue: (r) => r.unitName },
    { key: "o365SecurityGroup", label: "Grupo da Microsoft", getValue: (r) => r.o365SecurityGroup },
    { key: "managerName", label: "Gestor responsável", getValue: (r) => r.managerName },
    { key: "riskLevel", label: "Prioridade do setor", getValue: (r) => r.riskLevel },
    { key: "lgpdClearance", label: "Pode ver dados protegidos", getValue: (r) => r.lgpdClearance },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Filiais e setores"
        description="Cadastre suas filiais, departamentos e setores. Cada veículo e usuário fica ligado a uma filial."
      />

      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button
          variant={activeTab === "hierarquia" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("hierarquia")}
        >
          <Layers className="mr-1.5 size-4" aria-hidden="true" />
          Resumo
        </Button>
        <Button
          variant={activeTab === "empresas" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("empresas")}
        >
          Empresas ({companies.length})
        </Button>
        <Button
          variant={activeTab === "departamentos" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("departamentos")}
        >
          Departamentos ({departments.length})
        </Button>
        <Button
          variant={activeTab === "setores" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("setores")}
        >
          Setores ({sectors.length})
        </Button>
        <Button
          variant={activeTab === "unidades" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("unidades")}
        >
          Filiais ({units.length})
        </Button>
      </div>

      {activeTab === "hierarquia" && (
        <EnterpriseExcelGrid
          title="Resumo da estrutura"
          subtitle="Empresa, departamento, setor e filial lado a lado. Filtre e exporte em PDF, Excel ou CSV."
          moduleName="Estrutura"
          emptyMessage="Nenhum setor cadastrado ainda. Crie departamentos e setores nas abas ao lado."
          rows={hierarchyRows}
          columns={hierarchyColumns}
          getRowId={(row) => row.id}
          defaultGroupByKey="companyName"
        />
      )}

      {activeTab === "empresas" && (
        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          <Card>
            <CardContent className="pt-6">
              <h3 className="mb-3 text-base font-semibold">Nova empresa</h3>
              <form onSubmit={handleCreateCompany} className="space-y-3">
                <div>
                  <Label htmlFor="comp-name">Nome da empresa</Label>
                  <Input
                    id="comp-name"
                    required
                    value={companyForm.name}
                    onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: TransCentro Logística Ltda."
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="comp-cnpj">CNPJ</Label>
                  <Input
                    id="comp-cnpj"
                    required
                    value={companyForm.cnpj}
                    onChange={(e) => setCompanyForm((p) => ({ ...p, cnpj: e.target.value }))}
                    placeholder="00.000.000/0000-00"
                    className="mt-1 font-mono"
                  />
                </div>
                <button
                  type="button"
                  className="text-xs font-medium text-primary hover:underline"
                  aria-expanded={companyMoreOpen}
                  onClick={() => setCompanyMoreOpen((open) => !open)}
                >
                  {companyMoreOpen ? "Menos opções" : "Mais opções"}
                </button>
                {companyMoreOpen ? (
                  <div>
                    <Label htmlFor="comp-trade">Nome fantasia (opcional)</Label>
                    <Input
                      id="comp-trade"
                      value={companyForm.tradeName}
                      onChange={(e) => setCompanyForm((p) => ({ ...p, tradeName: e.target.value }))}
                      className="mt-1"
                    />
                  </div>
                ) : null}
                <Button type="submit" className="w-full" disabled={createCompany.isPending}>
                  <Plus className="mr-1.5 size-4" aria-hidden="true" />
                  Adicionar empresa
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {companies.length === 0 ? (
              <p className="text-sm text-muted-foreground md:col-span-2">Nenhuma empresa cadastrada. Preencha o nome e o CNPJ ao lado para começar.</p>
            ) : null}
            {companies.map((c) => (
              <Card key={c.id}>
                <CardContent className="space-y-2 pt-6">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{c.name}</h3>
                      <p className="font-mono text-xs text-muted-foreground">CNPJ: {c.cnpj || "não informado"}</p>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">Nome fantasia: {c.trade_name || MISSING_VALUE}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {activeTab === "departamentos" && (
        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          <Card>
            <CardContent className="pt-6">
              <h3 className="mb-3 text-base font-semibold">Novo departamento</h3>
              <form onSubmit={handleCreateDepartment} className="space-y-3">
                <div>
                  <Label>Empresa</Label>
                  <Select
                    value={deptForm.companyId}
                    onValueChange={(val) => setDeptForm((p) => ({ ...p, companyId: val }))}
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Selecione a empresa" />
                    </SelectTrigger>
                    <SelectContent>
                      {companies.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="dept-name">Nome do departamento</Label>
                  <Input
                    id="dept-name"
                    required
                    value={deptForm.name}
                    onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: Manutenção"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="dept-code">Código do departamento</Label>
                  <Input
                    id="dept-code"
                    required
                    value={deptForm.code}
                    onChange={(e) => setDeptForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="MANUT"
                    className="mt-1 font-mono uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="dept-o365">Grupo da Microsoft (opcional)</Label>
                  <Input
                    id="dept-o365"
                    value={deptForm.o365SecurityGroup}
                    onChange={(e) =>
                      setDeptForm((p) => ({ ...p, o365SecurityGroup: e.target.value }))
                    }
                    className="mt-1 font-mono text-xs uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="dept-mgr">Gestor responsável</Label>
                  <Input
                    id="dept-mgr"
                    required
                    value={deptForm.managerName}
                    onChange={(e) => setDeptForm((p) => ({ ...p, managerName: e.target.value }))}
                    placeholder="Nome do gestor"
                    className="mt-1"
                  />
                </div>
                <label className="flex cursor-pointer items-start gap-2 pt-1 text-xs">
                  <input
                    type="checkbox"
                    className="mt-0.5"
                    checked={deptForm.lgpdClearance}
                    onChange={(e) =>
                      setDeptForm((p) => ({ ...p, lgpdClearance: e.target.checked }))
                    }
                  />
                  <span>Permitir ver dados protegidos a quem entrar pelo login único da Microsoft com o grupo deste departamento (o acesso fica registrado)</span>
                </label>
                <p className="text-xs text-muted-foreground">
                  Esta marca passa a valer quando o login único da Microsoft estiver ligado e o grupo deste departamento estiver preenchido. Para dar a permissão a uma pessoa específica, use Configurações → Usuários.
                </p>
                <Button type="submit" className="w-full">
                  <Plus className="mr-1.5 size-4" aria-hidden="true" />
                  Criar departamento
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {departments.length === 0 ? (
              <p className="text-sm text-muted-foreground md:col-span-2">Nenhum departamento cadastrado. Preencha o formulário ao lado para criar o primeiro.</p>
            ) : null}
            {departments.map((d) => {
              const comp = companies.find((c) => c.id === d.companyId);
              return (
                <Card key={d.id}>
                  <CardContent className="space-y-2 pt-6">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">{d.name}</h3>
                        <p className="font-mono text-xs text-muted-foreground">
                          Código: {d.code} • {comp?.name ?? "Sem empresa"}
                        </p>
                      </div>
                      <Badge variant={d.canRevealConfidential ? "default" : "secondary"}>
                        {d.canRevealConfidential ? "Vê dados protegidos" : "Só dados comuns"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">Gestor: {d.managerName}</p>
                    {d.canRevealConfidential ? (
                      <p className="text-xs text-muted-foreground">
                        {d.entraGroupName
                          ? `Vale para quem entrar pelo login único da Microsoft no grupo ${d.entraGroupName} quando o login único estiver ligado.`
                          : "Passa a valer quando o login único da Microsoft estiver ligado e o grupo deste departamento for informado."}
                      </p>
                    ) : null}
                    {d.entraGroupName ? (
                      <div className="flex items-center gap-1.5 rounded bg-muted px-2.5 py-1 text-xs">
                        <ShieldCheck className="size-3.5 text-status-ok" aria-hidden="true" />
                        Grupo da Microsoft: {d.entraGroupName}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === "setores" && (
        <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
          <Card>
            <CardContent className="pt-6">
              <h3 className="mb-3 text-base font-semibold">Novo setor</h3>
              <form onSubmit={handleCreateSector} className="space-y-3">
                <div>
                  <Label>Departamento</Label>
                  <Select
                    value={sectorForm.departmentId}
                    onValueChange={(val) => setSectorForm((p) => ({ ...p, departmentId: val }))}
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue placeholder="Selecione o departamento" />
                    </SelectTrigger>
                    <SelectContent>
                      {departments.map((d) => (
                        <SelectItem key={d.id} value={d.id}>
                          {d.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="sec-name">Nome do setor</Label>
                  <Input
                    id="sec-name"
                    required
                    value={sectorForm.name}
                    onChange={(e) => setSectorForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: Pátio de carga"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="sec-code">Código do setor</Label>
                  <Input
                    id="sec-code"
                    required
                    value={sectorForm.code}
                    onChange={(e) => setSectorForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="PATIO"
                    className="mt-1 font-mono uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="sec-unit">Filial</Label>
                  <Select
                    value={sectorForm.unitId}
                    onValueChange={(val) => setSectorForm((p) => ({ ...p, unitId: val }))}
                  >
                    <SelectTrigger id="sec-unit" className="mt-1">
                      <SelectValue placeholder="Selecione a filial" />
                    </SelectTrigger>
                    <SelectContent>
                      {units.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Prioridade do setor</Label>
                  <Select
                    value={sectorForm.riskLevel}
                    onValueChange={(val) =>
                      setSectorForm((p) => ({
                        ...p,
                        riskLevel: val as "Alto" | "Médio" | "Baixo",
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Alto">Alta</SelectItem>
                      <SelectItem value="Médio">Média</SelectItem>
                      <SelectItem value="Baixo">Baixa</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs">
                  <input
                    type="checkbox"
                    checked={sectorForm.requiresDualSignOff}
                    onChange={(e) =>
                      setSectorForm((p) => ({ ...p, requiresDualSignOff: e.target.checked }))
                    }
                  />
                  <span>Exigir assinatura do motorista e do supervisor</span>
                </label>
                <Button type="submit" className="w-full">
                  <Plus className="mr-1.5 size-4" aria-hidden="true" />
                  Criar setor
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {sectors.length === 0 ? (
              <p className="text-sm text-muted-foreground md:col-span-2">Nenhum setor cadastrado. Preencha o formulário ao lado para criar o primeiro.</p>
            ) : null}
            {sectors.map((s) => {
              const dept = departments.find((d) => d.id === s.departmentId);
              return (
                <Card key={s.id}>
                  <CardContent className="space-y-2 pt-6">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">
                          {s.name} ({s.code})
                        </h3>
                        <p className="text-xs text-muted-foreground">
                          Departamento: {dept?.name ?? "Sem departamento"}
                        </p>
                      </div>
                      <Badge
                        variant={
                          s.slaMinutes <= 15
                            ? "destructive"
                            : s.slaMinutes <= 30
                              ? "default"
                              : "secondary"
                        }
                      >
                        Prazo: {s.slaMinutes} min
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">Filial: {s.unitName || MISSING_VALUE}</p>
                    <p className="text-xs font-medium">
                      Supervisor: {s.supervisorName || "não informado"}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === "unidades" && (
        <>
          <div className="mb-4 flex max-w-md items-center justify-between">
            <Label htmlFor="unit-search" className="sr-only">
              Buscar filiais
            </Label>
            <div className="relative w-full">
              <Search
                className=" absolute top-2.5 left-3 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id="unit-search"
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Buscar por nome, código ou cidade"
                className="bg-card pl-9"
              />
            </div>
            <Button className="ml-4 shrink-0" onClick={openCreateUnit}>
              <Plus aria-hidden="true" />
              Nova filial
            </Button>
          </div>
          {queryUnits.isPending ? (
            <div className="space-y-3" aria-label="Carregando filiais">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-24 w-full" />
              ))}
            </div>
          ) : queryUnits.error ? (
            <ErrorState error={queryUnits.error} onRetry={() => void queryUnits.refetch()} />
          ) : filteredUnits.length === 0 ? (
            <EmptyState
              icon={Building2}
              title={normalizedTerm ? "Nenhuma filial encontrada" : "Nenhuma filial cadastrada"}
              description={
                normalizedTerm
                  ? "Tente outro nome, código ou cidade."
                  : "Cadastre a primeira filial para organizar veículos, usuários e checklists."
              }
              action={
                normalizedTerm ? (
                  <Button variant="outline" onClick={() => setTerm("")}>
                    Limpar busca
                  </Button>
                ) : (
                  <Button onClick={openCreateUnit}>
                    <Plus aria-hidden="true" />
                    Nova filial
                  </Button>
                )
              }
            />
          ) : (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {filteredUnits.map((unit) => (
                  <Card key={unit.id}>
                    <CardContent className="pt-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h2 className="font-semibold">{unit.name}</h2>
                          <p className="mt-1 font-mono text-xs text-muted-foreground">
                            {unit.code}
                          </p>
                        </div>
                        <Button size="sm" variant="outline" onClick={() => openEditUnit(unit)}>
                          <Pencil aria-hidden="true" />
                          Editar
                        </Button>
                      </div>
                      <div className="mt-4 space-y-2 text-sm text-muted-foreground">
                        <p className="flex items-center gap-2">
                          <MapPin className="size-4 shrink-0" aria-hidden="true" />
                          {unit.address || "Cidade e estado não informados"}
                        </p>
                        <p>
                          Fuso horário: {timezoneLabel(unit.timezone)}
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
              {queryUnits.hasNextPage ? (
                <div className="mt-4 text-center">
                  <Button
                    variant="outline"
                    disabled={queryUnits.isFetchingNextPage}
                    onClick={() => void queryUnits.fetchNextPage()}
                  >
                    {queryUnits.isFetchingNextPage ? "Carregando…" : "Carregar mais filiais"}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </>
      )}

      <Dialog open={openUnitModal} onOpenChange={setOpenUnitModal}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editingUnit ? "Editar filial" : "Nova filial"}</DialogTitle>
            <DialogDescription>
              A cidade e o estado formam o endereço da filial.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitUnit}>
            <div>
              <Label htmlFor="unit-name">Nome</Label>
              <Input
                id="unit-name"
                className="mt-2"
                required
                minLength={2}
                value={unitForm.name}
                onChange={(event) =>
                  setUnitForm((current) => ({ ...current, name: event.target.value }))
                }
              />
            </div>
            <div>
              <Label htmlFor="unit-code">Código</Label>
              <Input
                id="unit-code"
                className="mt-2 font-mono"
                required
                minLength={2}
                value={unitForm.code}
                onChange={(event) =>
                  setUnitForm((current) => ({
                    ...current,
                    code: event.target.value.toUpperCase(),
                  }))
                }
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
              <div>
                <Label htmlFor="unit-city">Cidade</Label>
                <Input
                  id="unit-city"
                  className="mt-2"
                  required={!editingUnit || Boolean((editingUnit.address ?? "").trim()) || Boolean(unitForm.state)}
                  value={unitForm.city}
                  onChange={(event) =>
                    setUnitForm((current) => ({ ...current, city: event.target.value }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="unit-state">Estado (UF)</Label>
                <Select
                  value={
                    unitForm.state ||
                    (editingUnit && !(editingUnit.address ?? "").trim() && !unitForm.city.trim() ? NO_UF : "")
                  }
                  onValueChange={(value) =>
                    setUnitForm((current) => ({
                      ...current,
                      state: value === NO_UF ? "" : value,
                    }))
                  }
                >
                  <SelectTrigger id="unit-state" className="mt-2">
                    <SelectValue placeholder="UF" />
                  </SelectTrigger>
                  <SelectContent>
                    {editingUnit && !(editingUnit.address ?? "").trim() && !unitForm.city.trim() ? (
                      <SelectItem value={NO_UF}>Não informado</SelectItem>
                    ) : null}
                    {BR_STATES.map((uf) => (
                      <SelectItem key={uf} value={uf}>
                        {uf}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label htmlFor="unit-timezone">Fuso horário</Label>
              <Select
                value={unitForm.timezone}
                onValueChange={(value) => setUnitForm((current) => ({ ...current, timezone: value }))}
              >
                <SelectTrigger id="unit-timezone" className="mt-2">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIMEZONE_OPTIONS.some((option) => option.value === unitForm.timezone) ? null : (
                    <SelectItem value={unitForm.timezone}>{timezoneLabel(unitForm.timezone)}</SelectItem>
                  )}
                  {TIMEZONE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpenUnitModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saveUnit.isPending}>
                {saveUnit.isPending ? "Salvando…" : "Salvar filial"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
