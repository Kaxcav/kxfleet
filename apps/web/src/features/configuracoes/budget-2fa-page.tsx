import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, KeyRound, ShieldCheck, ShieldOff } from "lucide-react";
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
import { opsApi } from "../../lib/ops-api";
import { notify } from "../shared/notify";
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

export function Budget2faPage() {
  const queryClient = useQueryClient();
  const [enrollment, setEnrollment] = useState<EnrollmentData | null>(null);
  const [code, setCode] = useState("");
  const [confirmDisable, setConfirmDisable] = useState(false);
  const [copiedField, setCopiedField] = useState<"secret" | null>(null);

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
      notify.success("QR gerado. Leia com o aplicativo e digite o código para concluir.");
    },
    onError: (error) => {
      notify.error(error, "Não foi possível preparar o código de segurança.");
    },
  });

  const activateMutation = useMutation({
    mutationFn: (totpCode: string) => opsApi.activateBudget2fa(totpCode),
    onSuccess: () => {
      setEnrollment(null);
      setCode("");
      setCopiedField(null);
      void queryClient.invalidateQueries({ queryKey: ["budget-2fa"] });
      notify.success("Código de segurança ligado.");
    },
    onError: (error) => {
      notify.error(error, "Não foi possível ligar o código de segurança. Confira o código digitado.");
    },
  });

  const disableMutation = useMutation({
    mutationFn: opsApi.disableBudget2fa,
    onSuccess: () => {
      setConfirmDisable(false);
      void queryClient.invalidateQueries({ queryKey: ["budget-2fa"] });
      notify.success("Código de segurança desligado. Para ligar de novo, será preciso refazer o cadastro.");
    },
    onError: (error) => {
      notify.error(error, "Não foi possível desligar o código de segurança.");
    },
  });

  const copyToClipboard = async (value: string, field: "secret", successMessage: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      notify.success(successMessage);
    } catch {
      notify.errorText("Não foi possível copiar sozinho. Selecione o texto e copie à mão.");
    }
  };

  const handleActivateSubmit = (event: FormEvent) => {
    event.preventDefault();
    const cleaned = code.replace(/\D/g, "").slice(0, 6);
    if (cleaned.length !== 6) {
      notify.errorText("Digite os 6 números que aparecem no aplicativo.");
      return;
    }
    activateMutation.mutate(cleaned);
  };

  const pageDescription =
    "Quem aprovar um orçamento no portal precisará digitar um código de 6 números gerado por um aplicativo no celular (Google Authenticator ou Authy).";

  if (statusQuery.isPending) {
    return <PageSkeleton cards={1} />;
  }

  if (statusQuery.error || !statusQuery.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Código de segurança de orçamentos" description={pageDescription} />
        <ErrorState
          error={statusQuery.error ?? new Error("status")}
          onRetry={() => void statusQuery.refetch()}
        />
      </div>
    );
  }

  const status = statusQuery.data;
  const activatedAtLabel = formatActivatedAt(status.activated_at);

  return (
    <div className="space-y-6">
      <PageHeader title="Código de segurança de orçamentos" description={pageDescription} />

      {status.enabled ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="size-5" aria-hidden="true" />
              Código de segurança
            </CardTitle>
            <Badge variant="default">Ligado</Badge>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {activatedAtLabel
                ? `Ligado desde ${activatedAtLabel}.`
                : "O código de segurança está ligado para aprovações de orçamento."}
            </p>

            <Alert>
              <AlertTitle>Atenção ao desligar</AlertTitle>
              <AlertDescription>
                Ao desligar, o cadastro atual deixa de valer na hora. Para ligar de novo será preciso refazer o cadastro.
              </AlertDescription>
            </Alert>

            {confirmDisable ? (
              <div
                role="alertdialog"
                aria-labelledby="disable-2fa-title"
                className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
              >
                <p id="disable-2fa-title" className="text-sm font-medium text-destructive">
                  Desligar o código de segurança?
                </p>
                <p className="text-xs text-muted-foreground">
                  Os orçamentos protegidos não poderão ser aprovados até que o código seja ligado de novo, com um novo cadastro.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={disableMutation.isPending}
                    onClick={() => disableMutation.mutate()}
                  >
                    <ShieldOff className="size-4" aria-hidden="true" />
                    {disableMutation.isPending ? "Desligando…" : "Desligar código"}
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
                  Desligar código de segurança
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
                Ligar o código de segurança
              </CardTitle>
              <Badge variant="secondary">Desligado</Badge>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Para ligar, vamos mostrar um QR para você ler com o aplicativo autenticador. Depois, digite o código de 6 números que ele mostrar.
              </p>
              <div>
                <Button
                  type="button"
                  disabled={enrollMutation.isPending || activateMutation.isPending}
                  onClick={() => enrollMutation.mutate()}
                >
                  <KeyRound className="size-4" aria-hidden="true" />
                  {enrollMutation.isPending ? "Preparando…" : "Ligar código de segurança"}
                </Button>
              </div>
            </CardContent>
          </Card>

          {enrollment && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <KeyRound className="size-5" aria-hidden="true" />
                  Cadastre no aplicativo
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <Alert>
                  <AlertTitle>Conclua o cadastro antes de sair desta tela</AlertTitle>
                  <AlertDescription>
                    Este QR só aparece uma vez e não dá para ver de novo. Termine o cadastro abaixo.
                  </AlertDescription>
                </Alert>

                <p className="text-sm text-muted-foreground">
                  Abra o aplicativo autenticador no celular e leia o QR abaixo.
                </p>

                <div className="flex flex-col items-center gap-2">
                  <div className="rounded-lg border border-border bg-white p-4">
                    <QRCodeSVG
                      value={enrollment.otpauth_uri}
                      size={180}
                      level="M"
                      marginSize={0}
                      aria-label="QR para cadastrar o aplicativo autenticador"
                    />
                  </div>
                  <span className="text-xs text-muted-foreground">Leia com o aplicativo autenticador</span>
                </div>

                <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Não consegue ler o QR? Digite a chave</summary>
                <div className="mt-3 space-y-2">
                  <Label htmlFor="budget-2fa-secret">Chave para digitar no aplicativo</Label>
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
                </details>

                <form onSubmit={handleActivateSubmit} className="space-y-3 border-t border-border pt-4">
                  <div className="max-w-xs space-y-1.5">
                    <Label htmlFor="budget-2fa-code">Código de 6 números do aplicativo</Label>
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
                    {activateMutation.isPending ? "Ligando…" : "Ligar"}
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
