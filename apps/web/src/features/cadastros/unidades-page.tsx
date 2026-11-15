import { useState, type FormEvent } from "react";
import { useInfiniteQuery, useMutation, useQueryClient, useQuery } from "@tanstack/react-query";
import { Building2, Layers, MapPin, Network, Pencil, Plus, Search, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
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
import { api } from "../../lib/api";
import { opsApi, type Department as OrgDepartment, type Sector as OrgSector } from "../../lib/ops-api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import {
  EnterpriseExcelGrid,
  type EnterpriseExcelGridColumn,
} from "../shared/enterprise-excel-grid";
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
  >("hierarquia");

  const [term, setTerm] = useState("");
  const [openUnitModal, setOpenUnitModal] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Unit>();
  const [unitForm, setUnitForm] = useState<UnitForm>(initialUnitForm);

  // Company creation state
  const [companyForm, setCompanyForm] = useState({
    name: "",
    cnpj: "",
    holdingName: "Holding",
    entraTenantDomain: "corp.kxfleet.com.br",
    taxRegime: "Lucro Real" as "Lucro Real" | "Lucro Presumido" | "Simples Nacional",
  });

  // Department creation state
  const [deptForm, setDeptForm] = useState({
    companyId: "",
    name: "",
    code: "",
    o365SecurityGroup: "GRP-O365-NOVO-DEPTO",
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
    unitName: "Matriz",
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
      const body = {
        name: input.name.trim(),
        code: input.code.trim().toUpperCase(),
        address: `${input.city.trim()} - ${input.state.trim().toUpperCase()}`,
        timezone: input.timezone.trim(),
      };
      if (editingUnit) {
        return unwrap(
          api.PATCH("/units/{id}", { params: { path: { id: editingUnit.id } }, body }),
        );
      }
      return unwrap(api.POST("/units", { body }));
    },
    onSuccess: () => {
      toast.success(editingUnit ? "Unidade atualizada." : "Unidade criada.");
      setOpenUnitModal(false);
      setEditingUnit(undefined);
      setUnitForm(initialUnitForm);
      void queryClient.invalidateQueries({ queryKey: ["units"] });
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
    },
    onError: (error) => toast.error(error.message),
  });

  const openCreateUnit = () => {
    setEditingUnit(undefined);
    setUnitForm(initialUnitForm);
    setOpenUnitModal(true);
  };

  const openEditUnit = (unit: Unit) => {
    const address = unit.address ?? "";
    const stateMatch = address.match(/\s+-\s+([A-Za-z]{2})$/);
    setEditingUnit(unit);
    setUnitForm({
      name: unit.name,
      code: unit.code,
      city: stateMatch?.index !== undefined ? address.slice(0, stateMatch.index) : address,
      state: stateMatch?.[1]?.toUpperCase() ?? "",
      timezone: unit.timezone,
    });
    setOpenUnitModal(true);
  };

  const submitUnit = (event: FormEvent) => {
    event.preventDefault();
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
    onSuccess: (company) => { void invalidateOrg(); setCompanyForm((prev) => ({ ...prev, name: "", cnpj: "" })); toast.success(`Empresa ${company.name} cadastrada.`); },
    onError: (error) => toast.error(`Não foi possível cadastrar a empresa: ${error.message}`),
  });
  const createDepartment = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createDepartment>[0]) => opsApi.createDepartment(payload),
    onSuccess: (dept) => { void invalidateOrg(); setDeptForm((prev) => ({ ...prev, name: "", code: "", managerName: "" })); toast.success(`Departamento ${dept.name} cadastrado.`); },
    onError: (error) => toast.error(`Não foi possível cadastrar o departamento: ${error.message}`),
  });
  const createSector = useMutation({
    mutationFn: (payload: Parameters<typeof opsApi.createSector>[0]) => opsApi.createSector(payload),
    onSuccess: (sector) => { void invalidateOrg(); setSectorForm((prev) => ({ ...prev, name: "", code: "" })); toast.success(`Setor ${sector.name} cadastrado.`); },
    onError: (error) => toast.error(`Não foi possível cadastrar o setor: ${error.message}`),
  });

  const handleCreateCompany = (e: FormEvent) => {
    e.preventDefault();
    if (!companyForm.name.trim()) return;
    createCompany.mutate({
      name: companyForm.name.trim(),
      trade_name: companyForm.holdingName.trim(),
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
      lgpdClearance: dept?.canRevealConfidential
        ? "Autorizado Break-Glass (Art. 37)"
        : "Apenas Dados Públicos",
      riskLevel: sector.slaMinutes <= 15 ? "Alto" : sector.slaMinutes <= 30 ? "Médio" : "Baixo",
    };
  });

  const hierarchyColumns: EnterpriseExcelGridColumn<HierarchyRow>[] = [
    { key: "companyName", label: "Empresa / Filial", getValue: (r) => r.companyName },
    { key: "cnpj", label: "CNPJ", getValue: (r) => r.cnpj },
    { key: "departmentName", label: "Departamento", getValue: (r) => r.departmentName },
    { key: "sectorName", label: "Setor Operacional", getValue: (r) => `${r.sectorName} (${r.sectorCode})` },
    { key: "unitName", label: "Unidade Física", getValue: (r) => r.unitName },
    { key: "o365SecurityGroup", label: "Security Group O365 (IAM)", getValue: (r) => r.o365SecurityGroup },
    { key: "managerName", label: "Gestor Responsável", getValue: (r) => r.managerName },
    { key: "riskLevel", label: "Risco Operacional", getValue: (r) => r.riskLevel },
    { key: "lgpdClearance", label: "Escopo LGPD", getValue: (r) => r.lgpdClearance },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Estrutura Organizacional Multi-Nível (Empresas, Departamentos, Setores & Unidades)"
        description="Requisito 2.3: Crie e vincule Empresas (CNPJs), Departamentos, Setores Operacionais e Grupos do Microsoft 365 (Entra ID) com isolamento RLS e DLP LGPD."
      />

      <div className="flex flex-wrap gap-2 border-b pb-3">
        <Button
          variant={activeTab === "hierarquia" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("hierarquia")}
        >
          <Layers className="mr-1.5 size-4" />
          Matriz Consolidada (Grid Excel)
        </Button>
        <Button
          variant={activeTab === "empresas" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("empresas")}
        >
          Empresas / CNPJs ({companies.length})
        </Button>
        <Button
          variant={activeTab === "departamentos" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("departamentos")}
        >
          Departamentos & O365 ({departments.length})
        </Button>
        <Button
          variant={activeTab === "setores" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("setores")}
        >
          Setores Operacionais ({sectors.length})
        </Button>
        <Button
          variant={activeTab === "unidades" ? "default" : "outline"}
          size="sm"
          onClick={() => setActiveTab("unidades")}
        >
          Unidades Físicas API ({units.length})
        </Button>
      </div>

      {activeTab === "hierarquia" && (
        <EnterpriseExcelGrid
          title="Matriz Hierárquica Corporativa (Holding ➔ Empresa ➔ Departamento ➔ Setor ➔ Unidade)"
          subtitle="Filtre por coluna estilo Excel, agrupe por Empresa ou Departamento e exporte para PDF, Excel (.xlsx) ou CSV."
          moduleName="Estrutura-Organizacional"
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
              <h3 className="mb-3 text-base font-semibold">Cadastrar Nova Empresa / Filial CNPJ</h3>
              <form onSubmit={handleCreateCompany} className="space-y-3">
                <div>
                  <Label htmlFor="comp-name">Razão Social / Nome da Empresa</Label>
                  <Input
                    id="comp-name"
                    required
                    value={companyForm.name}
                    onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: TransCentro Logística Integrada S.A."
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
                    placeholder="00.000.000/0001-00"
                    className="mt-1 font-mono"
                  />
                </div>
                <div>
                  <Label htmlFor="comp-holding">Holding Controladora</Label>
                  <Input
                    id="comp-holding"
                    required
                    value={companyForm.holdingName}
                    onChange={(e) => setCompanyForm((p) => ({ ...p, holdingName: e.target.value }))}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="comp-domain">Domínio Federado Microsoft 365 (Entra ID)</Label>
                  <Input
                    id="comp-domain"
                    required
                    value={companyForm.entraTenantDomain}
                    onChange={(e) =>
                      setCompanyForm((p) => ({ ...p, entraTenantDomain: e.target.value }))
                    }
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label>Regime Tributário</Label>
                  <Select
                    value={companyForm.taxRegime}
                    onValueChange={(val) =>
                      setCompanyForm((p) => ({
                        ...p,
                        taxRegime: val as "Lucro Real" | "Lucro Presumido" | "Simples Nacional",
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Lucro Real">Lucro Real</SelectItem>
                      <SelectItem value="Lucro Presumido">Lucro Presumido</SelectItem>
                      <SelectItem value="Simples Nacional">Simples Nacional</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Button type="submit" className="w-full">
                  <Plus className="mr-1.5 size-4" />
                  Adicionar Empresa à Holding
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {companies.map((c) => (
              <Card key={c.id}>
                <CardContent className="space-y-2 pt-6">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{c.name}</h3>
                      <p className="font-mono text-xs text-muted-foreground">CNPJ: {c.cnpj}</p>
                    </div>
                    
                  </div>
                  <p className="text-xs text-muted-foreground">Marca / Holding: {c.trade_name || "—"}</p>
                  <div className="flex items-center gap-1.5 rounded bg-status-live/10 px-2.5 py-1 font-mono text-xs text-status-live">
                    <Network className="size-3.5" />
                    CNPJ: {c.cnpj || "não informado"}
                  </div>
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
              <h3 className="mb-3 text-base font-semibold">Criar Novo Departamento Corporativo</h3>
              <form onSubmit={handleCreateDepartment} className="space-y-3">
                <div>
                  <Label>Empresa Vinculada</Label>
                  <Select
                    value={deptForm.companyId}
                    onValueChange={(val) => setDeptForm((p) => ({ ...p, companyId: val }))}
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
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
                  <Label htmlFor="dept-name">Nome do Departamento</Label>
                  <Input
                    id="dept-name"
                    required
                    value={deptForm.name}
                    onChange={(e) => setDeptForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: Prevenção de Perdas & Sinistros"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="dept-code">Código do Departamento</Label>
                  <Input
                    id="dept-code"
                    required
                    value={deptForm.code}
                    onChange={(e) => setDeptForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="SIN-PERDAS"
                    className="mt-1 font-mono uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="dept-o365">Security Group do Office 365 (Entra ID)</Label>
                  <Input
                    id="dept-o365"
                    required
                    value={deptForm.o365SecurityGroup}
                    onChange={(e) =>
                      setDeptForm((p) => ({ ...p, o365SecurityGroup: e.target.value }))
                    }
                    placeholder="GRP-O365-SINISTROS"
                    className="mt-1 font-mono text-xs uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="dept-mgr">Gestor Responsável</Label>
                  <Input
                    id="dept-mgr"
                    required
                    value={deptForm.managerName}
                    onChange={(e) => setDeptForm((p) => ({ ...p, managerName: e.target.value }))}
                    placeholder="Nome do Gestor"
                    className="mt-1"
                  />
                </div>
                <label className="flex cursor-pointer items-center gap-2 pt-1 text-xs">
                  <input
                    type="checkbox"
                    checked={deptForm.lgpdClearance}
                    onChange={(e) =>
                      setDeptForm((p) => ({ ...p, lgpdClearance: e.target.checked }))
                    }
                  />
                  <span>Habilitar permissão Break-Glass auditada para campos sigilosos LGPD</span>
                </label>
                <Button type="submit" className="w-full">
                  <Plus className="mr-1.5 size-4" />
                  Criar Departamento
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            {departments.map((d) => {
              const comp = companies.find((c) => c.id === d.companyId);
              return (
                <Card key={d.id}>
                  <CardContent className="space-y-2 pt-6">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-semibold">{d.name}</h3>
                        <p className="font-mono text-xs text-muted-foreground">
                          Código: {d.code} • {comp?.name ?? "Holding"}
                        </p>
                      </div>
                      <Badge variant={d.canRevealConfidential ? "default" : "secondary"}>
                        {d.canRevealConfidential ? "Clearance LGPD" : "Público"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">Gestor: {d.managerName}</p>
                    <div className="flex items-center gap-1.5 rounded bg-muted px-2.5 py-1 font-mono text-xs">
                      <ShieldCheck className="size-3.5 text-status-ok" />
                      {d.entraGroupName}
                    </div>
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
              <h3 className="mb-3 text-base font-semibold">Criar Novo Setor Operacional</h3>
              <form onSubmit={handleCreateSector} className="space-y-3">
                <div>
                  <Label>Departamento Vinculado</Label>
                  <Select
                    value={sectorForm.departmentId}
                    onValueChange={(val) => setSectorForm((p) => ({ ...p, departmentId: val }))}
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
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
                  <Label htmlFor="sec-name">Nome do Setor</Label>
                  <Input
                    id="sec-name"
                    required
                    value={sectorForm.name}
                    onChange={(e) => setSectorForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder="Ex.: Doca Fria & Câmara Refrigerada"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="sec-code">Código do Setor</Label>
                  <Input
                    id="sec-code"
                    required
                    value={sectorForm.code}
                    onChange={(e) => setSectorForm((p) => ({ ...p, code: e.target.value }))}
                    placeholder="DOCA-FRIA"
                    className="mt-1 font-mono uppercase"
                  />
                </div>
                <div>
                  <Label htmlFor="sec-unit">Unidade / Base Física</Label>
                  <Input
                    id="sec-unit"
                    required
                    value={sectorForm.unitName}
                    onChange={(e) => setSectorForm((p) => ({ ...p, unitName: e.target.value }))}
                    placeholder="Ex: Matriz, Filial Sul, Centro de Distribuição"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label>Nível de Criticidade / Risco Operacional</Label>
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
                      <SelectItem value="Alto">Alto Risco (Bloqueio Imediato)</SelectItem>
                      <SelectItem value="Médio">Médio Risco</SelectItem>
                      <SelectItem value="Baixo">Baixo Risco</SelectItem>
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
                  <span>Exigir dupla assinatura (Operador + Supervisor) nos Checklists</span>
                </label>
                <Button type="submit" className="w-full">
                  <Plus className="mr-1.5 size-4" />
                  Criar Setor Operacional
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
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
                          Depto: {dept?.name ?? "Operações"}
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
                        SLA {s.slaMinutes} min
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">Unidade: {s.unitName}</p>
                    <p className="text-xs font-medium">
                      Supervisor: {s.supervisorName || "não informado"} • SLA {s.slaMinutes} min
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
              Buscar unidades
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
              Nova unidade
            </Button>
          </div>
          {queryUnits.isPending ? (
            <div className="space-y-3" aria-label="Carregando unidades">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-24 w-full" />
              ))}
            </div>
          ) : queryUnits.error ? (
            <ErrorState error={queryUnits.error} onRetry={() => void queryUnits.refetch()} />
          ) : filteredUnits.length === 0 ? (
            <EmptyState
              icon={Building2}
              title={normalizedTerm ? "Nenhuma unidade encontrada" : "Nenhuma unidade cadastrada"}
              description={
                normalizedTerm
                  ? "Tente outro nome, código ou cidade."
                  : "Cadastre a primeira base para organizar veículos, usuários e vistorias."
              }
              action={
                normalizedTerm ? (
                  <Button variant="outline" onClick={() => setTerm("")}>
                    Limpar busca
                  </Button>
                ) : (
                  <Button onClick={openCreateUnit}>
                    <Plus aria-hidden="true" />
                    Nova unidade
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
                          {unit.address || "Cidade e UF não informadas"}
                        </p>
                        <p>
                          Fuso: <span className="font-mono text-xs">{unit.timezone}</span>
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
                    {queryUnits.isFetchingNextPage ? "Carregando…" : "Carregar mais unidades"}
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
            <DialogTitle>{editingUnit ? "Editar unidade" : "Nova unidade"}</DialogTitle>
            <DialogDescription>
              A cidade e a UF compõem o endereço da unidade. O fuso deve seguir o padrão IANA.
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
            <div className="grid gap-4 sm:grid-cols-[1fr_100px]">
              <div>
                <Label htmlFor="unit-city">Cidade</Label>
                <Input
                  id="unit-city"
                  className="mt-2"
                  required
                  value={unitForm.city}
                  onChange={(event) =>
                    setUnitForm((current) => ({ ...current, city: event.target.value }))
                  }
                />
              </div>
              <div>
                <Label htmlFor="unit-state">UF</Label>
                <Input
                  id="unit-state"
                  className="mt-2 uppercase"
                  required
                  minLength={2}
                  maxLength={2}
                  value={unitForm.state}
                  onChange={(event) =>
                    setUnitForm((current) => ({
                      ...current,
                      state: event.target.value.toUpperCase(),
                    }))
                  }
                />
              </div>
            </div>
            <div>
              <Label htmlFor="unit-timezone">Fuso horário</Label>
              <Input
                id="unit-timezone"
                className="mt-2 font-mono"
                required
                value={unitForm.timezone}
                onChange={(event) =>
                  setUnitForm((current) => ({ ...current, timezone: event.target.value }))
                }
                placeholder="America/Sao_Paulo"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpenUnitModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={saveUnit.isPending}>
                {saveUnit.isPending ? "Salvando…" : "Salvar unidade"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
