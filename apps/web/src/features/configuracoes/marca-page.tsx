import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ImagePlus, KeyRound, LayoutTemplate, Network, Palette, Save, SunMoon } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent, CardDescription,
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
import { hexToOklch, oklchToHex, PICKER_FALLBACK } from "../../lib/color-convert";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { friendlyError, UserError } from "../shared/errors";
import { notify } from "../shared/notify";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";
import { brandColorMessage, brandFieldMessage } from "./marca/cor";
import { CORPORATE_PRESETS, type CorporateThemePreset } from "./marca/presets";
import { SIDEBAR_CHOICES, sidebarChoice } from "./marca/menu";

function isLogoType(value: string): value is Schema["PhotoContentType"] {
  return value === "image/jpeg" || value === "image/png" || value === "image/webp";
}

async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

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
      notify.success("Aparência salva.");
    },
    onError: (error) => {
      applyBranding(originalBranding.current, document.documentElement);
      const contrastRefused =
        error instanceof ApiError &&
        error.status === 400 &&
        `${error.problem?.detail ?? error.problem?.title ?? error.message}`
          .toLocaleLowerCase("pt-BR")
          .includes("contraste");
      const message = contrastRefused
        ? "Essa cor é de tom médio e o texto sobre ela fica difícil de ler. Escolha uma cor mais clara ou mais escura."
        : friendlyError(error, { fallback: "Não foi possível salvar a aparência. Tente de novo." });
      setFormError(message);
      notify.errorText(message);
    },
  });

  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      if (!isLogoType(file.type)) throw new UserError("Use uma imagem JPEG, PNG ou WebP.");
      if (file.size === 0 || file.size > 2 * 1024 * 1024)
        throw new UserError("A logo deve ter no máximo 2 MB.");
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
        throw new UserError("Não foi possível enviar a logo agora. Tente de novo em instantes.");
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
      notify.success("Logo enviada. Clique em Salvar para aplicar.");
    },
    onError: (error) => notify.error(error, "Não foi possível enviar a logo."),
  });

  // Mesma regra do servidor: confere o contraste antes de enviar, para a pessoa ver o motivo aqui.
  const colorMessage = brandColorMessage(branding.primary_oklch, branding.primary_dark_oklch);
  const lightColorMessage = brandFieldMessage(branding.primary_oklch, "tema claro");
  const darkColorMessage = brandFieldMessage(branding.primary_dark_oklch, "tema escuro");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (colorMessage) {
      setFormError(colorMessage);
      return;
    }
    if (branding.primary_oklch && !parseOklch(branding.primary_oklch)) {
      setFormError(
        "O código da cor clara não está no formato esperado. Escolha a cor pelo seletor.",
      );
      return;
    }
    if (branding.primary_dark_oklch && !parseOklch(branding.primary_dark_oklch)) {
      setFormError(
        "O código da cor escura não está no formato esperado. Escolha a cor pelo seletor.",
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
    notify.success(`Cores "${preset.label}" aplicadas. Clique em Salvar para manter.`);
  };

  return (
    <form onSubmit={submit}>
      <div className="grid gap-6 xl:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette aria-hidden="true" />
                Logo e cores
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              {formError ? (
                <Alert variant="destructive" role="alert">
                  <AlertTitle>Não foi possível salvar a aparência</AlertTitle>
                  <AlertDescription>{formError}</AlertDescription>
                </Alert>
              ) : null}

              <div>
                <Label>Cores prontas</Label>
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
                      <span
                        aria-hidden="true"
                        className="h-3 w-full rounded-sm"
                        style={{ backgroundColor: preset.lightOklch }}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <Label htmlFor="brand-name">Nome da empresa</Label>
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
                  <Label htmlFor="brand-primary">Cor principal (tema claro)</Label>
                  <input
                    id="brand-primary"
                    type="color"
                    className="mt-2 block h-10 w-full cursor-pointer rounded-md border border-input bg-background p-1"
                    value={oklchToHex(branding.primary_oklch ?? "") ?? PICKER_FALLBACK}
                    onChange={(event) =>
                      preview({ ...branding, primary_oklch: hexToOklch(event.target.value) ?? branding.primary_oklch })
                    }
                    aria-describedby={lightColorMessage ? "brand-color-help brand-primary-problem" : "brand-color-help"}
                    aria-invalid={lightColorMessage ? true : undefined}
                  />
                  {lightColorMessage ? (
                    <p id="brand-primary-problem" className="mt-1 text-xs text-destructive" role="alert">
                      {lightColorMessage}
                    </p>
                  ) : null}
                </div>
                <div>
                  <Label htmlFor="brand-primary-dark">Cor principal (tema escuro)</Label>
                  <input
                    id="brand-primary-dark"
                    type="color"
                    className="mt-2 block h-10 w-full cursor-pointer rounded-md border border-input bg-background p-1"
                    value={oklchToHex(branding.primary_dark_oklch ?? "") ?? PICKER_FALLBACK}
                    onChange={(event) =>
                      preview({ ...branding, primary_dark_oklch: hexToOklch(event.target.value) ?? branding.primary_dark_oklch })
                    }
                    aria-describedby={darkColorMessage ? "brand-color-help brand-primary-dark-problem" : "brand-color-help"}
                    aria-invalid={darkColorMessage ? true : undefined}
                  />
                  {darkColorMessage ? (
                    <p id="brand-primary-dark-problem" className="mt-1 text-xs text-destructive" role="alert">
                      {darkColorMessage}
                    </p>
                  ) : null}
                </div>
              </div>
              <p id="brand-color-help" className="text-xs text-muted-foreground">
                Escolha cores que deixem o texto fácil de ler. Cores de tom médio (nem claras nem escuras o bastante) são recusadas, e o aviso aparece aqui mesmo.
              </p>
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Avançado: código da cor</summary>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="brand-primary-code">Código da cor (tema claro)</Label>
                    <Input
                      id="brand-primary-code"
                      className="mt-2 font-mono text-xs"
                      value={branding.primary_oklch}
                      onChange={(event) => preview({ ...branding, primary_oklch: event.target.value })}
                    />
                  </div>
                  <div>
                    <Label htmlFor="brand-primary-dark-code">Código da cor (tema escuro)</Label>
                    <Input
                      id="brand-primary-dark-code"
                      className="mt-2 font-mono text-xs"
                      value={branding.primary_dark_oklch}
                      onChange={(event) => preview({ ...branding, primary_dark_oklch: event.target.value })}
                    />
                  </div>
                </div>
              </details>
              <div>
                <Label htmlFor="brand-logo">Logo da empresa</Label>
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
                  Imagem JPEG, PNG ou WebP, até 2 MB.
                </p>
                {uploadLogo.isPending ? (
                  <p className="mt-2 text-sm text-muted-foreground" role="status">
                    Enviando a logo…
                  </p>
                ) : null}
              </div>
              <div>
                <Label htmlFor="brand-logo-url">Link da logo (opcional)</Label>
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
              <div className="space-y-2">
                <Button
                  type="submit"
                  disabled={save.isPending || uploadLogo.isPending || !name.trim() || colorMessage !== null}
                  title={colorMessage ?? undefined}
                  aria-describedby={colorMessage ? "brand-save-problem" : undefined}
                >
                  <Save aria-hidden="true" />
                  {save.isPending ? "Salvando…" : "Salvar"}
                </Button>
                {colorMessage ? (
                  <p id="brand-save-problem" className="text-xs text-destructive">
                    Não dá para salvar ainda. {colorMessage}
                  </p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <LayoutTemplate aria-hidden="true" />
                Tamanho dos textos e do menu
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Tamanho das linhas das tabelas</Label>
                  <Select
                    value={enterpriseState.layout.density}
                    onValueChange={(val) => setDensity(val as LayoutDensity)}
                  >
                    <SelectTrigger className="mt-2">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="compact">Compacta</SelectItem>
                      <SelectItem value="standard">Padrão</SelectItem>
                      <SelectItem value="comfortable">Confortável (bom para tablet)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Menu lateral</Label>
                  <Select
                    value={sidebarChoice(enterpriseState.layout.sidebarStyle)}
                    onValueChange={(val) =>
                      update((prev) => ({
                        ...prev,
                        layout: {
                          ...prev.layout,
                          sidebarStyle: val === "expanded" ? "expanded" : "compact",
                        },
                      }))
                    }
                  >
                    <SelectTrigger className="mt-2">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SIDEBAR_CHOICES.map((choice) => (
                        <SelectItem key={choice.value} value={choice.value}>
                          {choice.label}
                        </SelectItem>
                      ))}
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
                    Mostrar linhas de grade nas tabelas
                  </span>
                </label>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Network aria-hidden="true" />
                Login com Microsoft
              </CardTitle>
              <CardDescription>
                O login com a conta Microsoft (código do diretório, aplicativo, domínios e grupos) é
                configurado na tela de Login único (SSO).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button variant="outline" asChild>
                <Link to="/configuracoes/sso">
                  <KeyRound aria-hidden="true" />
                  Abrir Login único (SSO)
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>

        <aside className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <SunMoon aria-hidden="true" />
                Prévia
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
                  Tema claro
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={previewTheme === "dark" ? "default" : "outline"}
                  onClick={() => selectPreviewTheme("dark")}
                >
                  Tema escuro
                </Button>
              </div>
              <div className="rounded-lg border bg-card p-4">
                <div className="flex items-center gap-3">
                  {logoPreview ? (
                    <img
                      src={logoPreview}
                      alt={`Prévia da logo de ${name}`}
                      className="size-12 rounded-md object-contain"
                    />
                  ) : (
                    <span className="flex size-12 items-center justify-center rounded-md bg-muted">
                      <ImagePlus className="size-5 text-muted-foreground" aria-hidden="true" />
                    </span>
                  )}
                  <div>
                    <p className="font-semibold">{name || "Nome da empresa"}</p>
                    <p className="text-xs text-muted-foreground">
                      Linhas: {enterpriseState.layout.density === "compact" ? "compactas" : enterpriseState.layout.density === "comfortable" ? "confortáveis" : "padrão"}
                    </p>
                  </div>
                </div>
                <Button type="button" className="mt-5 w-full">
                  Botão principal
                </Button>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                O botão principal e o tamanho das linhas mudam aqui na hora, enquanto você edita.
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
        <PageHeader title="Aparência da empresa" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  return (
    <div>
      <PageHeader
        title="Aparência da empresa"
        description="Logo, cor e tamanho dos textos do sistema."
      />
      <BrandForm
        key={`${query.data.id}-${query.data.updated_at ?? "original"}`}
        tenant={query.data}
      />
    </div>
  );
}
