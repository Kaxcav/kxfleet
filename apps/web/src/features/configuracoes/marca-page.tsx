import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, LayoutTemplate, Network, Palette, Save, ShieldCheck, SunMoon } from "lucide-react";
import { toast } from "sonner";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "ui";
import { ApiError, api } from "../../lib/api";
import { applyBranding, cacheBranding, parseOklch, type Branding, type Theme } from "../../lib/branding";
import {
  type LayoutDensity,
  useEnterpriseStore,
} from "../../lib/enterprise-lgpd";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

function isLogoType(value: string): value is Schema["PhotoContentType"] {
  return value === "image/jpeg" || value === "image/png" || value === "image/webp";
}

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface CorporateThemePreset {
  id: string;
  label: string;
  lightOklch: string;
  darkOklch: string;
  badge: string;
}

const CORPORATE_PRESETS: readonly CorporateThemePreset[] = [
  {
    id: "kxfleet-orange",
    label: "Laranja Operacional KxFleet",
    lightOklch: "oklch(0.65 0.2 40)",
    darkOklch: "oklch(0.75 0.18 45)",
    badge: "Padrão Frota",
  },
  {
    id: "m365-azure",
    label: "Azul Corporativo Microsoft 365",
    lightOklch: "oklch(0.55 0.15 250)",
    darkOklch: "oklch(0.68 0.15 255)",
    badge: "Entra ID / O365",
  },
  {
    id: "ecofrota-emerald",
    label: "Verde EcoFrota & QSMS",
    lightOklch: "oklch(0.58 0.15 152)",
    darkOklch: "oklch(0.72 0.15 155)",
    badge: "ESG / QSMS",
  },
  {
    id: "executive-slate",
    label: "Grafite Executivo Blindado",
    lightOklch: "oklch(0.42 0.05 250)",
    darkOklch: "oklch(0.68 0.05 250)",
    badge: "Holding / Auditoria",
  },
  {
    id: "amber-logistics",
    label: "Âmbar Varejo & Distribuição",
    lightOklch: "oklch(0.66 0.17 62)",
    darkOklch: "oklch(0.76 0.17 65)",
    badge: "Alta Visibilidade",
  },
];

function BrandForm({ tenant }: { tenant: Schema["Tenant"] }) {
  const queryClient = useQueryClient();
  const originalBranding = useRef(tenant.branding);
  const objectUrl = useRef<string | undefined>(undefined);
  const [name, setName] = useState(tenant.name);
  const [branding, setBranding] = useState<Branding>({
    primary_oklch: tenant.branding?.primary_oklch ?? "",
    primary_dark_oklch:
      tenant.branding?.primary_dark_oklch ?? tenant.branding?.primary_oklch ?? "",
    logo_url: tenant.branding?.logo_url,
  });
  const [logoPreview, setLogoPreview] = useState(tenant.branding?.logo_url);
  const [previewTheme, setPreviewTheme] = useState<Theme>(
    document.documentElement.classList.contains("dark") ? "dark" : "light",
  );
  const [formError, setFormError] = useState("");

  const {
    state: enterpriseState,
    update,
    setDensity,
  } = useEnterpriseStore();

  useEffect(
    () => () => {
      applyBranding(originalBranding.current, document.documentElement);
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    [],
  );

  const preview = (next: Branding, theme?: Theme) => {
    setBranding(next);
    setFormError("");
    applyBranding(next, document.documentElement, theme);
  };

  const save = useMutation({
    mutationFn: () =>
      unwrap(
        api.PATCH("/tenant", {
          body: {
            name: name.trim(),
            branding: {
              primary_oklch: branding.primary_oklch || undefined,
              primary_dark_oklch: branding.primary_dark_oklch || undefined,
              logo_url: branding.logo_url || undefined,
              name: name.trim(),
            },
          },
        }),
      ),
    onSuccess: (saved) => {
      originalBranding.current = saved.branding;
      applyBranding(saved.branding, document.documentElement);
      cacheBranding(saved.id, saved.branding);
      queryClient.setQueryData(["tenant", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setFormError("");
      toast.success("Marca white-label, cores e layout atualizados no ambiente.");
    },
    onError: (error) => {
      applyBranding(originalBranding.current, document.documentElement);
      if (
        error instanceof ApiError &&
        error.status === 400 &&
        `${error.problem?.detail ?? error.problem?.title ?? error.message}`
          .toLocaleLowerCase("pt-BR")
          .includes("contraste")
      ) {
        setFormError(
          "A API recusou a cor porque o contraste ficou abaixo de 4,5:1. Escolha uma primária com mais contraste para os temas claro e escuro.",
        );
      } else {
        setFormError(error.message);
      }
    },
  });

  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      if (!isLogoType(file.type)) throw new Error("Use uma imagem JPEG, PNG ou WebP.");
      if (file.size === 0 || file.size > 2 * 1024 * 1024)
        throw new Error("O logo deve ter entre 1 byte e 2 MiB.");
      const hash = await sha256(file);
      const presign = await unwrap(
        api.POST("/tenant/logo/presign", {
          body: { sha256: hash, bytes: file.size, content_type: file.type },
        }),
      );
      const response = await fetch(presign.upload_url, {
        method: "PUT",
        headers: { ...presign.headers, "Content-Type": file.type },
        body: file,
      });
      if (!response.ok)
        throw new Error(`O armazenamento recusou o envio do logo (${response.status}).`);
      const publicUrl = new URL(presign.upload_url);
      publicUrl.search = "";
      publicUrl.hash = "";
      return { file, logoUrl: publicUrl.toString() };
    },
    onSuccess: ({ file, logoUrl }) => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
      objectUrl.current = URL.createObjectURL(file);
      setLogoPreview(objectUrl.current);
      preview({ ...branding, logo_url: logoUrl });
      toast.success("Logo enviado com validação SHA-256. Salve a marca para concluir.");
    },
    onError: (error) => toast.error(error.message),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (branding.primary_oklch && !parseOklch(branding.primary_oklch)) {
      setFormError(
        "Informe a cor clara no formato oklch(L C H), por exemplo oklch(0.666 0.179 58).",
      );
      return;
    }
    if (branding.primary_dark_oklch && !parseOklch(branding.primary_dark_oklch)) {
      setFormError(
        "Informe a cor escura no formato oklch(L C H), por exemplo oklch(0.75 0.17 60).",
      );
      return;
    }
    save.mutate();
  };

  const selectPreviewTheme = (theme: Theme) => {
    setPreviewTheme(theme);
    applyBranding(branding, document.documentElement, theme);
  };

  const applyCorporatePreset = (preset: CorporateThemePreset) => {
    const nextBranding: Branding = {
      ...branding,
      primary_oklch: preset.lightOklch,
      primary_dark_oklch: preset.darkOklch,
    };
    preview(nextBranding, previewTheme);
    toast.success(`Preset "${preset.label}" aplicado em tempo real.`);
  };

  return (
    <form onSubmit={submit}>
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette aria-hidden="true" />
                Identidade Visual White-Label (Logo & Cores OKLCH WCAG AA)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {formError ? (
                <Alert variant="destructive" role="alert">
                  <AlertTitle>Não foi possível salvar a marca</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}

              <div>
                <Label>Presets Homologados de Tema Corporativo (Aplicação em 1 Clique)</Label>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {CORPORATE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyCorporatePreset(preset)}
                      className="flex flex-col items-start gap-1 rounded-lg border bg-card p-2.5 text-left text-xs transition hover:border-primary/60 hover:bg-muted/40"
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span className="font-semibold">{preset.label}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {preset.badge}
                        </Badge>
                      </div>
                      <span className="font-mono text-[10px] text-muted-foreground">
                        {preset.lightOklch}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label htmlFor="brand-name">Nome exibido da Plataforma / Empresa</Label>
                <Input
                  id="brand-name"
                  className="mt-2"
                  required
                  minLength={2}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="brand-primary">Primária no tema claro (OKLCH)</Label>
                  <Input
                    id="brand-primary"
                    className="mt-2 font-mono text-xs"
                    required
                    value={branding.primary_oklch}
                    onChange={(event) =>
                      preview({ ...branding, primary_oklch: event.target.value })
                    }
                    placeholder="oklch(0.666 0.179 58)"
                    aria-describedby="brand-color-help"
                  />
                </div>
                <div>
                  <Label htmlFor="brand-primary-dark">Primária no tema escuro (OKLCH)</Label>
                  <Input
                    id="brand-primary-dark"
                    className="mt-2 font-mono text-xs"
                    required
                    value={branding.primary_dark_oklch}
                    onChange={(event) =>
                      preview({ ...branding, primary_dark_oklch: event.target.value })
                    }
                    placeholder="oklch(0.75 0.17 60)"
                    aria-describedby="brand-color-help"
                  />
                </div>
              </div>
              <p id="brand-color-help" className="text-xs text-muted-foreground">
                Use valores OKLCH. A API valida matematicamente contraste mínimo de 4,5:1 (WCAG AA)
                nos dois temas antes de gravar.
              </p>
              <div>
                <Label htmlFor="brand-logo">Logo do tenant (Validação de integridade SHA-256)</Label>
                <Input
                  id="brand-logo"
                  className="mt-2"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploadLogo.isPending}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) uploadLogo.mutate(file);
                  }}
                />
                <p className="mt-1 text-xs text-muted-foreground">
                  JPEG, PNG ou WebP, até 2 MiB. O hash SHA-256 é assinado no navegador antes do PUT S3.
                </p>
                {uploadLogo.isPending ? (
                  <p className="mt-2 text-sm text-muted-foreground" role="status">
                    Calculando hash SHA-256 e enviando logo…
                  </p>
                ) : null}
              </div>
              <div>
                <Label htmlFor="brand-logo-url">URL pública do logo</Label>
                <Input
                  id="brand-logo-url"
                  className="mt-2"
                  type="url"
                  value={branding.logo_url ?? ""}
                  onChange={(event) => {
                    setLogoPreview(event.target.value || undefined);
                    preview({ ...branding, logo_url: event.target.value || undefined });
                  }}
                  placeholder="https://cdn.exemplo.com/logo.png"
                />
              </div>
              <Button
                type="submit"
                disabled={save.isPending || uploadLogo.isPending || !name.trim()}
              >
                <Save aria-hidden="true" />
                {save.isPending ? "Salvando…" : "Salvar marca white-label"}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <LayoutTemplate aria-hidden="true" />
                Personalização de Layout Operacional & Densidade Estilo Excel (Requisitos 1 & 2.2)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Densidade Visual das Tabelas e Grids</Label>
                  <Select
                    value={enterpriseState.layout.density}
                    onValueChange={(val) => setDensity(val as LayoutDensity)}
                  >
                    <SelectTrigger className="mt-2">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="compact">Compacta (Estilo Planilha Excel)</SelectItem>
                      <SelectItem value="standard">Padrão Corporativo</SelectItem>
                      <SelectItem value="comfortable">Confortável (Pátio / Tablet Luva)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Comportamento da Barra Lateral (Sidebar)</Label>
                  <Select
                    value={enterpriseState.layout.sidebarStyle}
                    onValueChange={(val) =>
                      update((prev) => ({
                        ...prev,
                        layout: {
                          ...prev.layout,
                          sidebarStyle: val as "expanded" | "compact" | "floating",
                        },
                      }))
                    }
                  >
                    <SelectTrigger className="mt-2">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="expanded">Expandida Completa</SelectItem>
                      <SelectItem value="compact">Recolhida em Ícones</SelectItem>
                      <SelectItem value="floating">Modo Foco Operacional</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2.5 rounded-lg border bg-muted/20 p-3 text-xs">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enterpriseState.layout.excelGridBorders}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        layout: { ...prev.layout, excelGridBorders: e.target.checked },
                      }))
                    }
                  />
                  <span className="font-medium">
                    Ativar Bordas de Célula Estilo Planilha Excel em Todos os Grids Operacionais
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enterpriseState.layout.showDlpWatermarkInExports}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        layout: { ...prev.layout, showDlpWatermarkInExports: e.target.checked },
                      }))
                    }
                  />
                  <span className="font-medium">
                    Estampar Carimbo Jurídico LGPD Art. 46 nas Exportações PDF, Excel (.xlsx) e CSV
                  </span>
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Network aria-hidden="true" />
                Federação IAM & Microsoft 365 / Entra ID (Requisito 2.1)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 text-sm sm:grid-cols-2">
                <div>
                  <Label>Microsoft Entra ID Tenant ID</Label>
                  <Input
                    value={enterpriseState.o365Config.tenantId}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: { ...prev.o365Config, tenantId: e.target.value },
                      }))
                    }
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label>Application (Client) ID</Label>
                  <Input
                    value={enterpriseState.o365Config.clientId}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: { ...prev.o365Config, clientId: e.target.value },
                      }))
                    }
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label>Domínio Federado Office 365</Label>
                  <Input
                    value={enterpriseState.o365Config.allowedDomains[0] ?? "corporativo.com.br"}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: {
                          ...prev.o365Config,
                          allowedDomains: [e.target.value, ...prev.o365Config.allowedDomains.slice(1)],
                        },
                      }))
                    }
                    className="mt-1 font-mono text-xs"
                  />
                </div>
                <div>
                  <Label>Protocolo de Federação IAM</Label>
                  <Select
                    value={enterpriseState.o365Config.protocol}
                    onValueChange={(val) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: {
                          ...prev.o365Config,
                          protocol: val as "OIDC_OAUTH2_PKCE" | "SAML_2_0_HYBRID",
                        },
                      }))
                    }
                  >
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="OIDC_OAUTH2_PKCE">OpenID Connect (OAuth 2.0 PKCE)</SelectItem>
                      <SelectItem value="SAML_2_0_HYBRID">SAML 2.0 Enterprise / Híbrido</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enterpriseState.o365Config.syncSecurityGroupsToDepartments}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: {
                          ...prev.o365Config,
                          syncSecurityGroupsToDepartments: e.target.checked,
                        },
                      }))
                    }
                  />
                  <span className="font-medium">
                    Sincronizar Security Groups do Entra ID para Departamentos e Setores (ABAC/RLS)
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enterpriseState.o365Config.enforceConditionalAccessMfa}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: { ...prev.o365Config, enforceConditionalAccessMfa: e.target.checked },
                      }))
                    }
                  />
                  <span className="font-medium">
                    Exigir MFA Corporativo + Conditional Access (Intune) para Sessões e Break-Glass LGPD
                  </span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={enterpriseState.o365Config.scimProvisioningEnabled}
                    onChange={(e) =>
                      update((prev) => ({
                        ...prev,
                        o365Config: { ...prev.o365Config, scimProvisioningEnabled: e.target.checked },
                      }))
                    }
                  />
                  <span className="font-medium">
                    Provisionamento e Revogação Automática de Ciclo de Vida via SCIM 2.0
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="font-semibold text-muted-foreground">
                  Security Groups O365 Mapeados:
                </span>
                {enterpriseState.o365Profile.groups.map((group) => (
                  <Badge key={group} variant="secondary" className="font-mono text-[10px]">
                    <ShieldCheck className="mr-1 size-3 text-emerald-600" />
                    {group}
                  </Badge>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <SunMoon aria-hidden="true" />
                Preview ao vivo
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="mb-4 flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={previewTheme === "light" ? "default" : "outline"}
                  onClick={() => selectPreviewTheme("light")}
                >
                  Cor clara
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewTheme === "dark" ? "default" : "outline"}
                  onClick={() => selectPreviewTheme("dark")}
                >
                  Cor escura
                </Button>
              </div>
              <div className="rounded-lg border bg-card p-4">
                <div className="flex items-center gap-3">
                  {logoPreview ? (
                    <img
                      src={logoPreview}
                      alt={`Preview do logo ${name}`}
                      className="size-12 rounded-md object-contain"
                    />
                  ) : (
                    <span className="flex size-12 items-center justify-center rounded-md bg-muted">
                      <ImagePlus className="size-5 text-muted-foreground" aria-hidden="true" />
                    </span>
                  )}
                  <div>
                    <p className="font-semibold">{name || "Nome do tenant"}</p>
                    <p className="text-xs text-muted-foreground">
                      Densidade: {enterpriseState.layout.density} • SSO O365 Ativo
                    </p>
                  </div>
                </div>
                <Button type="button" className="mt-5 w-full">
                  Ação com a nova marca
                </Button>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Badge>Destaque</Badge>
                  <Badge variant="secondary">WCAG AA &gt;= 4,5:1</Badge>
                  <Badge variant="outline">LGPD Art. 46</Badge>
                </div>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                O botão principal e a densidade das tabelas mudam em tempo real durante a edição.
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </form>
  );
}

export function MarcaPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({
    queryKey: ["tenant", tenantId],
    queryFn: () => unwrap(api.GET("/tenant", { params: { query: {} } })),
  });
  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error)
    return (
      <>
        <PageHeader title="Marca white-label" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  return (
    <div>
      <PageHeader
        title="Marca, Layout & Integração Office 365 (IAM)"
        description="Personalize logotipo SHA-256, paleta OKLCH, densidade estilo Excel e federação Microsoft Entra ID."
      />
      <BrandForm
        key={`${query.data.id}-${query.data.updated_at ?? "original"}`}
        tenant={query.data}
      />
    </div>
  );
}
