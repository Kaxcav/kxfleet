import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Palette, Save, SunMoon } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardContent, CardHeader, CardTitle, Input, Label } from "ui";
import { ApiError, api } from "../../lib/api";
import { applyBranding, cacheBranding, parseOklch, type Branding, type Theme } from "../../lib/branding";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

function isLogoType(value: string): value is Schema["PhotoContentType"] { return value === "image/jpeg" || value === "image/png" || value === "image/webp"; }
async function sha256(file: File): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function BrandForm({ tenant }: { tenant: Schema["Tenant"] }) {
  const queryClient = useQueryClient();
  const originalBranding = useRef(tenant.branding);
  const objectUrl = useRef<string | undefined>(undefined);
  const [name, setName] = useState(tenant.name);
  const [branding, setBranding] = useState<Branding>({ primary_oklch: tenant.branding?.primary_oklch ?? "", primary_dark_oklch: tenant.branding?.primary_dark_oklch ?? tenant.branding?.primary_oklch ?? "", logo_url: tenant.branding?.logo_url });
  const [logoPreview, setLogoPreview] = useState(tenant.branding?.logo_url);
  const [previewTheme, setPreviewTheme] = useState<Theme>(document.documentElement.classList.contains("dark") ? "dark" : "light");
  const [formError, setFormError] = useState("");
  useEffect(() => () => {
    applyBranding(originalBranding.current, document.documentElement);
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);
  const preview = (next: Branding, theme?: Theme) => {
    setBranding(next);
    setFormError("");
    applyBranding(next, document.documentElement, theme);
  };
  const save = useMutation({
    mutationFn: () => unwrap(api.PATCH("/tenant", { body: { name: name.trim(), branding: { primary_oklch: branding.primary_oklch || undefined, primary_dark_oklch: branding.primary_dark_oklch || undefined, logo_url: branding.logo_url || undefined, name: name.trim() } } })),
    onSuccess: (saved) => {
      originalBranding.current = saved.branding;
      applyBranding(saved.branding, document.documentElement);
      cacheBranding(saved.id, saved.branding);
      queryClient.setQueryData(["tenant", saved.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["bootstrap"] });
      setFormError("");
      toast.success("Marca atualizada e aplicada ao ambiente.");
    },
    onError: (error) => {
      applyBranding(originalBranding.current, document.documentElement);
      if (error instanceof ApiError && error.status === 400 && `${error.problem?.detail ?? error.problem?.title ?? error.message}`.toLocaleLowerCase("pt-BR").includes("contraste")) {
        setFormError("A API recusou a cor porque o contraste ficou abaixo de 4,5:1. Escolha uma primária com mais contraste para os temas claro e escuro.");
      } else {
        setFormError(error.message);
      }
    },
  });
  const uploadLogo = useMutation({
    mutationFn: async (file: File) => {
      if (!isLogoType(file.type)) throw new Error("Use uma imagem JPEG, PNG ou WebP.");
      if (file.size === 0 || file.size > 2 * 1024 * 1024) throw new Error("O logo deve ter entre 1 byte e 2 MiB.");
      const hash = await sha256(file);
      const presign = await unwrap(api.POST("/tenant/logo/presign", { body: { sha256: hash, bytes: file.size, content_type: file.type } }));
      const response = await fetch(presign.upload_url, { method: "PUT", headers: { ...presign.headers, "Content-Type": file.type }, body: file });
      if (!response.ok) throw new Error(`O armazenamento recusou o envio do logo (${response.status}).`);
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
      toast.success("Logo enviado. Salve a marca para concluir a alteração.");
    },
    onError: (error) => toast.error(error.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (branding.primary_oklch && !parseOklch(branding.primary_oklch)) { setFormError("Informe a cor clara no formato oklch(L C H), por exemplo oklch(0.666 0.179 58)."); return; }
    if (branding.primary_dark_oklch && !parseOklch(branding.primary_dark_oklch)) { setFormError("Informe a cor escura no formato oklch(L C H), por exemplo oklch(0.75 0.17 60)."); return; }
    save.mutate();
  };
  const selectPreviewTheme = (theme: Theme) => {
    setPreviewTheme(theme);
    applyBranding(branding, document.documentElement, theme);
  };

  return <form onSubmit={submit}><div className="grid gap-6 xl:grid-cols-[1fr_360px]"><Card><CardHeader><CardTitle className="flex items-center gap-2"><Palette aria-hidden="true" />Identidade da marca</CardTitle></CardHeader><CardContent className="space-y-5">
    {formError ? <Alert variant="destructive" role="alert"><AlertTitle>Não foi possível salvar a marca</AlertTitle><AlertDescription>{formError}</AlertDescription></Alert> : null}
    <div><Label htmlFor="brand-name">Nome exibido</Label><Input id="brand-name" className="mt-2" required minLength={2} value={name} onChange={(event) => setName(event.target.value)} /></div>
    <div className="grid gap-4 sm:grid-cols-2"><div><Label htmlFor="brand-primary">Primária no tema claro</Label><Input id="brand-primary" className="mt-2 font-mono text-xs" required value={branding.primary_oklch} onChange={(event) => preview({ ...branding, primary_oklch: event.target.value })} placeholder="oklch(0.666 0.179 58)" aria-describedby="brand-color-help" /></div><div><Label htmlFor="brand-primary-dark">Primária no tema escuro</Label><Input id="brand-primary-dark" className="mt-2 font-mono text-xs" required value={branding.primary_dark_oklch} onChange={(event) => preview({ ...branding, primary_dark_oklch: event.target.value })} placeholder="oklch(0.75 0.17 60)" aria-describedby="brand-color-help" /></div></div>
    <p id="brand-color-help" className="text-xs text-muted-foreground">Use somente valores OKLCH. A API valida contraste mínimo de 4,5:1 com o texto dos botões nos dois temas.</p>
    <div><Label htmlFor="brand-logo">Logo do tenant</Label><Input id="brand-logo" className="mt-2" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadLogo.isPending} onChange={(event) => { const file = event.target.files?.[0]; if (file) uploadLogo.mutate(file); }} /><p className="mt-1 text-xs text-muted-foreground">JPEG, PNG ou WebP, até 2 MiB. O SHA-256 é calculado no navegador antes do envio.</p>{uploadLogo.isPending ? <p className="mt-2 text-sm text-muted-foreground" role="status">Calculando hash e enviando logo…</p> : null}</div>
    <div><Label htmlFor="brand-logo-url">URL pública do logo</Label><Input id="brand-logo-url" className="mt-2" type="url" value={branding.logo_url ?? ""} onChange={(event) => { setLogoPreview(event.target.value || undefined); preview({ ...branding, logo_url: event.target.value || undefined }); }} placeholder="https://cdn.exemplo.com/logo.png" /></div>
    <Button type="submit" disabled={save.isPending || uploadLogo.isPending || !name.trim()}><Save aria-hidden="true" />{save.isPending ? "Salvando…" : "Salvar marca"}</Button>
  </CardContent></Card><aside className="space-y-4"><Card><CardHeader><CardTitle className="flex items-center gap-2"><SunMoon aria-hidden="true" />Preview ao vivo</CardTitle></CardHeader><CardContent><div className="mb-4 flex gap-2"><Button type="button" size="sm" variant={previewTheme === "light" ? "default" : "outline"} onClick={() => selectPreviewTheme("light")}>Cor clara</Button><Button type="button" size="sm" variant={previewTheme === "dark" ? "default" : "outline"} onClick={() => selectPreviewTheme("dark")}>Cor escura</Button></div><div className="rounded-lg border bg-card p-4"><div className="flex items-center gap-3">{logoPreview ? <img src={logoPreview} alt={`Preview do logo ${name}`} className="size-12 rounded-md object-contain" /> : <span className="flex size-12 items-center justify-center rounded-md bg-muted"><ImagePlus className="size-5 text-muted-foreground" aria-hidden="true" /></span>}<div><p className="font-semibold">{name || "Nome do tenant"}</p><p className="text-xs text-muted-foreground">Ambiente operacional</p></div></div><Button type="button" className="mt-5 w-full">Ação com a nova marca</Button><div className="mt-3 flex gap-2"><Badge>Destaque</Badge><Badge variant="secondary">Informação</Badge></div></div><p className="mt-3 text-xs text-muted-foreground">O botão principal do sistema também muda durante a edição. Ao sair sem salvar, a marca anterior é restaurada.</p></CardContent></Card></aside></div></form>;
}

export function MarcaPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({ queryKey: ["tenant", tenantId], queryFn: () => unwrap(api.GET("/tenant", { params: { query: {} } })) });
  if (query.isPending) return <PageSkeleton cards={2} />;
  if (query.error) return <><PageHeader title="Marca white-label" /><ErrorState error={query.error} onRetry={() => void query.refetch()} /></>;
  return <div><PageHeader title="Marca white-label" description="Personalize nome, logo e cores primárias com preview imediato." /><BrandForm key={`${query.data.id}-${query.data.updated_at ?? "original"}`} tenant={query.data} /></div>;
}
