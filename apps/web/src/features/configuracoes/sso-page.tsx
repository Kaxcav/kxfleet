import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Save, Trash2, Users } from "lucide-react";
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
  Switch,
} from "ui";
import { ApiError, api, apiBaseUrl, errorFrom } from "../../lib/api";
import { unwrap, useBusinessContext, type Schema } from "../shared/api";
import { ErrorState, PageHeader, PageSkeleton } from "../shared/states";

interface RoleMappingRow {
  id: string;
  groupObjectId: string;
  role: Schema["TenantSSORoleMapping"]["role"];
}

interface SsoFormProps {
  config: Schema["TenantSSOConfigView"] | null;
  tenantId: string;
}

const ROLE_OPTIONS: readonly {
  value: Schema["TenantSSORoleMapping"]["role"];
  label: string;
}[] = [
  { value: "tenant_admin", label: "Administrador (tenant_admin)" },
  { value: "manager", label: "Gerente (manager)" },
  { value: "inspector", label: "Vistoriador (inspector)" },
  { value: "driver", label: "Motorista (driver)" },
  { value: "viewer", label: "Visualizador (viewer)" },
];

function SsoForm({ config, tenantId }: SsoFormProps) {
  const queryClient = useQueryClient();
  const defaultCallback = `${apiBaseUrl()}/auth/entra/callback`;

  const [entraTenantId, setEntraTenantId] = useState(config?.entra_tenant_id ?? "");
  const [clientId, setClientId] = useState(config?.client_id ?? "");
  const [clientSecret, setClientSecret] = useState("");
  const [redirectUri, setRedirectUri] = useState(config?.redirect_uri || defaultCallback);
  const [issuer, setIssuer] = useState(config?.issuer ?? "");
  const [enabled, setEnabled] = useState(config?.enabled ?? false);
  const [allowedDomains, setAllowedDomains] = useState(
    config?.allowed_email_domains ? config.allowed_email_domains.join(", ") : "",
  );
  const [roleRows, setRoleRows] = useState<RoleMappingRow[]>(() => {
    if (!config?.group_role_map) return [];
    return Object.entries(config.group_role_map).map(([groupObjectId, mapping], index) => ({
      id: `row-${index}-${groupObjectId}`,
      groupObjectId,
      role: mapping.role,
    }));
  });

  const save = useMutation({
    mutationFn: (body: Schema["TenantSSOConfigInput"]) =>
      unwrap(
        api.PUT("/tenant/sso", {
          params: { query: {} },
          body,
        }),
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(["tenant-sso", tenantId], saved);
      void queryClient.invalidateQueries({ queryKey: ["tenant-sso", tenantId] });
      setClientSecret("");
      toast.success("Configuração de SSO salva com sucesso.");
    },
    onError: (error) => {
      toast.error(error.message);
    },
  });

  const handleAddRoleRow = () => {
    setRoleRows((prev) => [
      ...prev,
      {
        id: `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        groupObjectId: "",
        role: "viewer",
      },
    ]);
  };

  const handleRemoveRoleRow = (id: string) => {
    setRoleRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleGroupObjectIdChange = (id: string, groupObjectId: string) => {
    setRoleRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, groupObjectId } : row)),
    );
  };

  const handleRoleChange = (id: string, role: Schema["TenantSSORoleMapping"]["role"]) => {
    setRoleRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, role } : row)),
    );
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();

    const groupRoleMap: Record<string, Schema["TenantSSORoleMapping"]> = {};
    for (const row of roleRows) {
      const trimmedGroup = row.groupObjectId.trim();
      if (trimmedGroup) {
        groupRoleMap[trimmedGroup] = { role: row.role };
      }
    }

    const trimmedSecret = clientSecret.trim();
    const payload: Schema["TenantSSOConfigInput"] = {
      entra_tenant_id: entraTenantId.trim(),
      client_id: clientId.trim(),
      redirect_uri: redirectUri.trim() || defaultCallback,
      issuer: issuer.trim() ? issuer.trim() : undefined,
      enabled,
      allowed_email_domains: allowedDomains
        .split(",")
        .map((d) => d.trim())
        .filter((d) => d.length > 0),
      group_role_map: groupRoleMap,
      ...(trimmedSecret ? { client_secret: trimmedSecret } : {}),
    };

    save.mutate(payload);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {!config && (
        <Alert>
          <AlertTitle>SSO ainda não configurado</AlertTitle>
          <AlertDescription>
            Preencha os parâmetros de conexão do Microsoft Entra ID abaixo para habilitar o login único corporativo.
          </AlertDescription>
        </Alert>
      )}

      {config && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Status do provedor:</span>
          <Badge variant={config.enabled ? "default" : "secondary"}>
            {config.enabled ? "SSO Habilitado" : "SSO Desabilitado"}
          </Badge>
          {config.secret_set && (
            <Badge variant="outline">
              <KeyRound className="mr-1 size-3" />
              Client Secret configurado
            </Badge>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound aria-hidden="true" />
            Parâmetros do Microsoft Entra ID (OIDC)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
            <div className="space-y-0.5">
              <Label htmlFor="sso-enabled" className="text-sm font-medium">
                Habilitar autenticação SSO
              </Label>
              <p className="text-xs text-muted-foreground">
                Permite que os usuários deste tenant façam login via Microsoft 365 / Entra ID.
              </p>
            </div>
            <Switch
              id="sso-enabled"
              checked={enabled}
              onCheckedChange={setEnabled}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sso-entra-tenant-id">
                Directory (Tenant) ID <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sso-entra-tenant-id"
                required
                value={entraTenantId}
                onChange={(e) => setEntraTenantId(e.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                ID do locatário Microsoft Entra da organização.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sso-client-id">
                Application (Client) ID <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sso-client-id"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="00000000-0000-0000-0000-000000000000"
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                ID da aplicação registrada no portal Azure / Entra ID.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sso-client-secret">Client Secret</Label>
              <Input
                id="sso-client-secret"
                type="password"
                autoComplete="new-password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={
                  config?.secret_set
                    ? "•••••• (configurado — deixe em branco para manter)"
                    : "Informe o client secret"
                }
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                {config?.secret_set
                  ? "Chave secreta configurada. Deixe em branco para preservar a atual."
                  : "Chave secreta gerada no portal da Microsoft. Cifrada no cofre do servidor."}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sso-redirect-uri">
                Redirect URI <span className="text-destructive">*</span>
              </Label>
              <Input
                id="sso-redirect-uri"
                required
                value={redirectUri}
                onChange={(e) => setRedirectUri(e.target.value)}
                placeholder={defaultCallback}
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                URI de retorno registrada na Microsoft para recebimento do token OIDC.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sso-issuer">Emissor OIDC (Issuer URL — Opcional)</Label>
              <Input
                id="sso-issuer"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="https://login.microsoftonline.com/{tenant_id}/v2.0"
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                Opcional. Se vazio, utiliza o emissor padrão da Microsoft.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sso-allowed-domains">Domínios de e-mail permitidos</Label>
              <Input
                id="sso-allowed-domains"
                value={allowedDomains}
                onChange={(e) => setAllowedDomains(e.target.value)}
                placeholder="empresa.com.br, grupo.com"
              />
              <p className="text-xs text-muted-foreground">
                Domínios autorizados separados por vírgula. Filtra acessos federados.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users aria-hidden="true" />
              Mapeamento de Grupos do Entra ID para Perfis KxFleet
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Vincule grupos de segurança do Microsoft Entra aos perfis operacionais do sistema.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddRoleRow}
          >
            <Plus className="size-4" aria-hidden="true" />
            Adicionar grupo
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {roleRows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
              Nenhum mapeamento de grupo configurado. Clique em &quot;Adicionar grupo&quot; para mapear grupos de segurança.
            </p>
          ) : (
            <div className="space-y-2">
              {roleRows.map((row, index) => (
                <div
                  key={row.id}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3 sm:flex-row sm:items-center"
                >
                  <div className="flex-1 space-y-1">
                    <Label htmlFor={`group-id-${row.id}`} className="text-xs">
                      Object ID do Grupo Entra ID #{index + 1}
                    </Label>
                    <Input
                      id={`group-id-${row.id}`}
                      placeholder="Ex: 00000000-0000-0000-0000-000000000000"
                      value={row.groupObjectId}
                      onChange={(e) => handleGroupObjectIdChange(row.id, e.target.value)}
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="w-full space-y-1 sm:w-60">
                    <Label htmlFor={`group-role-${row.id}`} className="text-xs">
                      Perfil no KxFleet
                    </Label>
                    <Select
                      value={row.role}
                      onValueChange={(val) =>
                        handleRoleChange(row.id, val as Schema["TenantSSORoleMapping"]["role"])
                      }
                    >
                      <SelectTrigger id={`group-role-${row.id}`} className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {ROLE_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="sm:self-end">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveRoleRow(row.id)}
                      aria-label={`Remover mapeamento do grupo ${row.groupObjectId || `#${index + 1}`}`}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={save.isPending || !entraTenantId.trim() || !clientId.trim()}
        >
          <Save className="size-4" aria-hidden="true" />
          {save.isPending ? "Salvando…" : "Salvar configuração"}
        </Button>
      </div>
    </form>
  );
}

export function SsoPage() {
  const { tenantId } = useBusinessContext();
  const query = useQuery({
    queryKey: ["tenant-sso", tenantId],
    queryFn: async () => {
      const res = await api.GET("/tenant/sso", { params: { query: {} } });
      if (res.response.status === 404) {
        return null;
      }
      if (res.error !== undefined) {
        throw errorFrom(res.response.status, res.error);
      }
      return res.data;
    },
  });

  if (query.isPending) return <PageSkeleton cards={2} />;

  if (query.error) {
    if (query.error instanceof ApiError && query.error.status === 403) {
      return (
        <div className="space-y-6">
          <PageHeader
            title="SSO / Microsoft Entra ID"
            description="Configuração do provedor de identidade Microsoft 365 e Entra ID para autenticação única corporativa."
          />
          <Alert>
            <AlertTitle>Acesso restrito</AlertTitle>
            <AlertDescription>
              Requer perfil administrador do tenant.
            </AlertDescription>
          </Alert>
        </div>
      );
    }
    return (
      <div className="space-y-6">
        <PageHeader title="SSO / Microsoft Entra ID" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="SSO / Microsoft Entra ID"
        description="Configuração do provedor de identidade Microsoft 365 e Entra ID para autenticação única corporativa."
      />
      <SsoForm
        key={
          query.data
            ? `${query.data.client_id}-${query.data.entra_tenant_id}-${query.data.secret_set}`
            : "not-configured"
        }
        config={query.data}
        tenantId={tenantId}
      />
    </div>
  );
}
