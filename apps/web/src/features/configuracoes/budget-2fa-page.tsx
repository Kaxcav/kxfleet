import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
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
} from "ui";
import { ApiError } from "../../lib/api";
import { opsApi } from "../../lib/ops-api";
import { ErrorState, PageHeader, PageSkeleton, formatDateTime } from "../shared/states";

interface EnrollmentData {
  secret: string;
  otpauth_uri: string;
}

function formatBase32Secret(secret: string): string {
  const normalized = secret.replace(/\s+/g, "").toUpperCase();
  return normalized.match(/.{1,4}/g)?.join(" ") ?? normalized;
}

function formatActivatedAt(value: string | null): string | null {
  if (!value) return null;
  if (Number.isNaN(Date.parse(value))) return null;
  return formatDateTime(value);
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message || fallback;
  }
  return fallback;
}

export function Budget2faPage() {
  const queryClient = useQueryClient();
  const [enrollment, setEnrollment] = useState<EnrollmentData | null>(null);
  const [code, setCode] = useState("");
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [copiedField, setCopiedField] = useState<"secret" | "uri" | null>(null);

  const statusQuery = useQuery({
    queryKey: ["budget-2fa"],
    queryFn: opsApi.budget2faStatus,
  });

  const enrollMutation = useMutation({
    mutationFn: opsApi.enrollBudget2fa,
    onSuccess: (data) => {
      setEnrollment(data);
      setCode("");
      setCopiedField(null);
      toast.success("Novo segredo gerado. Conclua a ativação com o código do aplicativo.");
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Não foi possível gerar o segredo de 2FA."));
    },
  });

  const activateMutation = useMutation({
    mutationFn: (totpCode: string) => opsApi.activateBudget2fa(totpCode),
    onSuccess: () => {
      setEnrollment(null);
      setCode("");
      setCopiedField(null);
      void queryClient.invalidateQueries({ queryKey: ["budget-2fa"] });
      toast.success("2FA ativado");
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Não foi possível ativar o 2FA. Verifique o código."));
    },
  });

  const disableMutation = useMutation({
    mutationFn: opsApi.disableBudget2fa,
    onSuccess: () => {
      setConfirmDisable(false);
      void queryClient.invalidateQueries({ queryKey: ["budget-2fa"] });
      toast.success("2FA desativado. Será necessário um novo cadastro para reativar.");
    },
    onError: (error) => {
      toast.error(getErrorMessage(error, "Não foi possível desativar o 2FA."));
    },
  });

  const copyToClipboard = async (value: string, field: "secret" | "uri", successMessage: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      toast.success(successMessage);
    } catch {
      toast.error("Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.");
    }
  };

  const handleActivateSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = code.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length !== 6) {
      toast.error("Informe o código de 6 dígitos do aplicativo autenticador.");
      return;
    }
    activateMutation.mutate(cleaned);
  };

  const pageDescription =
    "Orçamentos marcados com 2FA só são aprovados no portal mediante um código TOTP; configure aqui um app autenticador (Google Authenticator, Authy, etc.).";

  if (statusQuery.isPending) {
    return <PageSkeleton cards={1} />;
  }

  if (statusQuery.error || !statusQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="2FA de Aprovação de Orçamento" description={pageDescription} />
        <ErrorState
          error={statusQuery.error ?? new Error("Não foi possível verificar o status do 2FA.")}
          onRetry={() => void statusQuery.refetch()}
        />
      </div>
    );
  }

  const status = statusQuery.data;
  const activatedAtLabel = formatActivatedAt(status.activated_at);

  return (
    <div className="space-y-6">
      <PageHeader title="2FA de Aprovação de Orçamento" description={pageDescription} />

      {status.enabled ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5" aria-hidden="true" />
              Autenticação em duas etapas
            </CardTitle>
            <Badge variant="default">2FA ativo</Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {activatedAtLabel
                ? `2FA ativo — ativado em ${activatedAtLabel}.`
                : "O segundo fator TOTP está ativo para aprovações de orçamento neste tenant."}
            </p>

            <Alert>
              <AlertTitle>Atenção ao desativar</AlertTitle>
              <AlertDescription>
                Ao desativar o 2FA, a chave atual deixa de valer imediatamente e será necessário realizar um novo cadastro para reativar.
              </AlertDescription>
            </Alert>

            {confirmDisable ? (
              <div
                role="alertdialog"
                aria-labelledby="disable-2fa-title"
                className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
              >
                <p id="disable-2fa-title" className="text-sm font-medium text-destructive">
                  Confirmar desativação do 2FA?
                </p>
                <p className="text-xs text-muted-foreground">
                  Orçamentos protegidos não poderão validar códigos até que um novo segredo seja gerado e ativado. Desativar exige novo cadastro para reativar.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={disableMutation.isPending}
                    onClick={() => disableMutation.mutate()}
                  >
                    <ShieldOff className="size-4" aria-hidden="true" />
                    {disableMutation.isPending ? "Desativando…" : "Confirmar desativação"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={disableMutation.isPending}
                    onClick={() => setConfirmDisable(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={disableMutation.isPending}
                  onClick={() => setConfirmDisable(true)}
                >
                  <ShieldOff className="size-4" aria-hidden="true" />
                  Desativar 2FA
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-5" aria-hidden="true" />
                Cadastro de aplicativo autenticador (TOTP)
              </CardTitle>
              <Badge variant="secondary">2FA inativo</Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Gere uma chave secreta para cadastrar manualmente no seu aplicativo autenticador e confirme com um código de 6 dígitos para ativar.
              </p>
              <div>
                <Button
                  type="button"
                  disabled={enrollMutation.isPending || activateMutation.isPending}
                  onClick={() => enrollMutation.mutate()}
                >
                  <KeyRound className="size-4" aria-hidden="true" />
                  {enrollMutation.isPending ? "Gerando segredo…" : "Gerar novo segredo"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {enrollment && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="size-5" aria-hidden="true" />
                  Inserir chave de configuração manualmente
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <Alert>
                  <AlertTitle>Guarde esta chave durante o cadastro</AlertTitle>
                  <AlertDescription>
                    Este segredo só aparece uma vez e não é recuperável depois. Conclua a ativação abaixo antes de sair desta tela.
                  </AlertDescription>
                </Alert>

                <p className="text-sm text-muted-foreground">
                  Abra seu app autenticador e escaneie o QR Code abaixo. Se preferir, escolha &apos;inserir chave de configuração&apos; / conta manual e digite a chave (tipo: baseada em tempo).
                </p>

                <div className="flex flex-col items-center gap-2">
                  <div className="rounded-lg border border-border bg-white p-4">
                    <QRCodeSVG
                      value={enrollment.otpauth_uri}
                      size={180}
                      level="M"
                      marginSize={0}
                      aria-label="QR Code para cadastro do autenticador"
                    />
                  </div>
                  <span className="text-xs text-muted-foreground">Escaneie com o app autenticador</span>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="budget-2fa-secret">Ou insira a chave manualmente (Base32)</Label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <code
                      id="budget-2fa-secret"
                      className="flex-1 select-all rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-base font-semibold tracking-wider text-foreground"
                    >
                      {formatBase32Secret(enrollment.secret)}
                    </code>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        void copyToClipboard(
                          enrollment.secret,
                          "secret",
                          "Chave copiada para a área de transferência.",
                        )
                      }
                    >
                      {copiedField === "secret" ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-4" aria-hidden="true" />
                      )}
                      {copiedField === "secret" ? "Copiado" : "Copiar chave"}
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="budget-2fa-otpauth">URI otpauth</Label>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
                    <pre
                      id="budget-2fa-otpauth"
                      className="flex-1 select-all overflow-x-auto whitespace-pre-wrap break-all rounded-md border border-border bg-muted/40 px-3 py-2 font-mono text-xs text-muted-foreground"
                    >
                      {enrollment.otpauth_uri}
                    </pre>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        void copyToClipboard(
                          enrollment.otpauth_uri,
                          "uri",
                          "URI otpauth copiada para a área de transferência.",
                        )
                      }
                    >
                      {copiedField === "uri" ? (
                        <Check className="size-4" aria-hidden="true" />
                      ) : (
                        <Copy className="size-4" aria-hidden="true" />
                      )}
                      {copiedField === "uri" ? "Copiado" : "Copiar URI"}
                    </Button>
                  </div>
                </div>

                <form onSubmit={handleActivateSubmit} className="space-y-3 border-t border-border pt-4">
                  <div className="max-w-xs space-y-1.5">
                    <Label htmlFor="budget-2fa-code">Código de verificação (6 dígitos)</Label>
                    <Input
                      id="budget-2fa-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      disabled={activateMutation.isPending}
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="000000"
                      className="font-mono text-center text-lg tracking-[0.35em]"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={activateMutation.isPending || code.length !== 6}
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                    {activateMutation.isPending ? "Ativando…" : "Ativar"}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
