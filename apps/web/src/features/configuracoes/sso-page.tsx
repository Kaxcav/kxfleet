import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Save, Trash2, Users } from "lucide-react";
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
import { ROLE_LABELS } from "../shared/labels";
import { notify } from "../shared/notify";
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
  { value: "tenant_admin", label: ROLE_LABELS.tenant_admin },
  { value: "manager", label: ROLE_LABELS.manager },
  { value: "inspector", label: ROLE_LABELS.inspector },
  { value: "driver", label: ROLE_LABELS.driver },
  { value: "viewer", label: ROLE_LABELS.viewer },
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
      notify.success("Login único (SSO) salvo.");
    },
    onError: (error) => {
      notify.error(error, "Não foi possível salvar o login único.");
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
          <AlertTitle>Login único (SSO) ainda não configurado</AlertTitle>
          <AlertDescription>
            Preencha os dados de conexão da Microsoft abaixo para deixar sua equipe entrar com a conta de trabalho.
          </AlertDescription>
        </Alert>
      )}

      {config && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Situação:</span>
          <Badge variant={config.enabled ? "default" : "secondary"}>
            {config.enabled ? "Ligado" : "Desligado"}
          </Badge>
          {config.secret_set && (
            <Badge variant="outline">
              <KeyRound className="mr-1 size-3" aria-hidden="true" />
              Chave secreta configurada
            </Badge>
          )}
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound aria-hidden="true" />
            Dados de conexão com a Microsoft
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between rounded-lg border border-border bg-card p-4">
            <div className="space-y-0.5">
              <Label htmlFor="sso-enabled" className="text-sm font-medium">
                Ligar o login único
              </Label>
              <p className="text-xs text-muted-foreground">
                Permite que os usuários da empresa entrem com a conta de trabalho da Microsoft.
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
                Código do diretório (Directory ID) <span className="text-destructive">*</span>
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
                Código do diretório da sua empresa na Microsoft.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sso-client-id">
                Código do aplicativo (Client ID) <span className="text-destructive">*</span>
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
                Código do aplicativo registrado no portal da Microsoft.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sso-client-secret">Chave secreta (Client Secret)</Label>
              <Input
                id="sso-client-secret"
                type="password"
                autoComplete="new-password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder={
                  config?.secret_set
                    ? "•••••• (já configurada; deixe em branco para manter)"
                    : "Informe a chave secreta"
                }
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                {config?.secret_set
                  ? "Chave secreta configurada. Deixe em branco para preservar a atual."
                  : "Chave gerada no portal da Microsoft. Ela é guardada com proteção."}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sso-redirect-uri">
                Endereço de retorno (Redirect URI) <span className="text-destructive">*</span>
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
                Endereço cadastrado na Microsoft para devolver o usuário ao sistema depois do login.
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sso-issuer">Endereço do emissor (opcional)</Label>
              <Input
                id="sso-issuer"
                value={issuer}
                onChange={(e) => setIssuer(e.target.value)}
                placeholder="https://login.microsoftonline.com/{tenant_id}/v2.0"
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                Se ficar vazio, usamos o endereço padrão da Microsoft.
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
                Só e-mails desses domínios podem entrar. Separe por vírgula.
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
              Perfis por grupo da Microsoft
            </CardTitle>
            <p className="mt-1 text-xs text-muted-foreground">
              Escolha qual perfil do sistema cada grupo da Microsoft recebe ao entrar.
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
              Nenhum grupo vinculado ainda. Clique em &quot;Adicionar grupo&quot; para vincular um grupo da Microsoft a um perfil.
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
                      Código do grupo na Microsoft (Object ID) #{index + 1}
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
                      Perfil no sistema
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
                      aria-label={`Remover o grupo ${row.groupObjectId || `#${index + 1}`}`}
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
          {save.isPending ? "Salvando…" : "Salvar"}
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
            title="Login único (SSO)"
            description="Deixe seus colaboradores entrarem com a conta de trabalho da Microsoft. Esta tela é para quem cuida do TI da empresa."
          />
          <Alert>
            <AlertTitle>Acesso restrito</AlertTitle>
            <AlertDescription>
              Só administradores podem ver esta tela.
            </AlertDescription>
          </Alert>
        </div>
      );
    }
    return (
      <div className="space-y-6">
        <PageHeader title="Login único (SSO)" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Login único (SSO)"
        description="Deixe seus colaboradores entrarem com a conta de trabalho da Microsoft. Esta tela é para quem cuida do TI da empresa."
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
