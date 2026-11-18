import { useEffect, useRef, useState, type FormEvent } from "react";
import { Mail } from "lucide-react";
import { Button, Input, Label } from "ui";
import { formLinkApi } from "./api";
import { BIG_BUTTON, ErrorNote, FillCard } from "./layout";
import {
  CODE_FORMAT_MESSAGE, codeProblem, requestCodeMessage, sanitizeCode, validCodeFormat, waitText,
} from "./link-state";

interface Props {
  token: string;
  /** E-mail mascarado do destinatário (ex.: o***@exemplo.com.br). */
  hint: string;
  onVerified(receipt: string): void;
}

/** Quanto tempo (s) o botão "Reenviar e-mail" fica desligado depois de um envio. */
const RESEND_WAIT_SECONDS = 30;

/** Pede o código por e-mail e confere os 6 números. Erros e bloqueio por tentativas, com o tempo de espera. */
export function CodeGate({ token, hint, onVerified }: Props) {
  const [sent, setSent] = useState(false);
  const [showField, setShowField] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState<"send" | "verify" | undefined>();
  const [error, setError] = useState<string>();
  const [info, setInfo] = useState<string>();
  const [blockedUntil, setBlockedUntil] = useState<number>();
  const [resendAt, setResendAt] = useState<number>();
  const [now, setNow] = useState(() => Date.now());
  const fieldRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (blockedUntil === undefined && resendAt === undefined) return undefined;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [blockedUntil, resendAt]);

  useEffect(() => { if (showField) fieldRef.current?.focus(); }, [showField]);

  const blockedSeconds = blockedUntil !== undefined ? Math.max(0, Math.ceil((blockedUntil - now) / 1000)) : 0;
  const resendSeconds = resendAt !== undefined ? Math.max(0, Math.ceil((resendAt - now) / 1000)) : 0;

  const sendCode = async () => {
    setBusy("send");
    setError(undefined);
    setInfo(undefined);
    try {
      await formLinkApi.requestCode(token);
      setSent(true);
      setShowField(true);
      setResendAt(Date.now() + RESEND_WAIT_SECONDS * 1000);
      setNow(Date.now());
      setInfo(`Enviamos um código de 6 números para ${hint}. Ele vale por 10 minutos.`);
    } catch (failure) {
      setError(requestCodeMessage(failure));
    } finally {
      setBusy(undefined);
    }
  };

  const verify = async (event: FormEvent) => {
    event.preventDefault();
    if (!validCodeFormat(code)) { setError(CODE_FORMAT_MESSAGE); return; }
    setBusy("verify");
    setError(undefined);
    try {
      const { receipt } = await formLinkApi.verifyCode(token, code);
      onVerified(receipt);
    } catch (failure) {
      const problem = codeProblem(failure);
      if (problem.kind === "blocked" && problem.retryAfter) { setBlockedUntil(Date.now() + problem.retryAfter * 1000); setNow(Date.now()); }
      setError(problem.message);
      setCode("");
    } finally {
      setBusy(undefined);
    }
  };

  const blocked = blockedSeconds > 0;
  return <FillCard className="my-auto">
    <Mail className="size-12 text-muted-foreground" aria-hidden="true" />
    <h1 className="mt-4 text-2xl font-semibold leading-tight">Confirme que é você</h1>
    <p className="mt-3 text-base leading-relaxed text-muted-foreground">
      Para abrir este formulário, enviamos um código de 6 números para o e-mail {hint}. Peça o código e digite aqui.
    </p>
    {info ? <p role="status" className="mt-3 rounded-lg bg-muted p-3 text-base">{info}</p> : null}
    {!sent ? <Button type="button" className={`${BIG_BUTTON} mt-5 w-full`} disabled={busy !== undefined} onClick={() => void sendCode()}>{busy === "send" ? "Enviando o e-mail…" : "Enviar código por e-mail"}</Button> : null}
    {!sent && !showField ? <Button type="button" variant="ghost" className="mt-2 h-12 w-full text-base" onClick={() => setShowField(true)}>Já tenho um código</Button> : null}
    {showField ? <form onSubmit={(event) => void verify(event)} className="mt-5">
      <Label htmlFor="form-code" className="text-base">Código de 6 números</Label>
      <Input
        id="form-code" ref={fieldRef} value={code} inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]*"
        aria-describedby={error ? "form-code-error" : undefined} aria-invalid={error ? true : undefined}
        className="mt-2 h-14 text-center font-mono text-2xl tracking-[0.5em]" placeholder="000000"
        onChange={(event) => { setCode(sanitizeCode(event.target.value)); setError(undefined); }}
      />
      {error ? <ErrorNote id="form-code-error">{error}</ErrorNote> : null}
      {blocked ? <p role="status" className="mt-3 text-base text-muted-foreground">Tente de novo em {waitText(blockedSeconds)}.</p> : null}
      <Button type="submit" className={`${BIG_BUTTON} mt-4 w-full`} disabled={busy !== undefined || blocked || code.length !== 6}>{busy === "verify" ? "Conferindo…" : "Confirmar código"}</Button>
      {sent ? <Button type="button" variant="outline" className="mt-3 h-12 w-full text-base" disabled={busy !== undefined || resendSeconds > 0} onClick={() => void sendCode()}>
        {resendSeconds > 0 ? `Reenviar e-mail (aguarde ${waitText(resendSeconds)})` : "Reenviar e-mail"}
      </Button> : null}
    </form> : error ? <ErrorNote>{error}</ErrorNote> : null}
  </FillCard>;
}
