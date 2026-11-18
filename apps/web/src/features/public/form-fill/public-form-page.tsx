import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "ui";
import { opsApi } from "../../../lib/ops-api";
import { ExtPortalPage } from "../ext-portal-page";
import { formLinkApi } from "./api";
import { CodeGate } from "./code-gate";
import { FillShell, LoadingScreen, MessageScreen, SecureNote, TerminalScreen } from "./layout";
import { INVALID_LINK_TEXT, viewForOpen, viewForOpenError, type LinkView } from "./link-state";
import { ReadyFill } from "./ready-fill";

/** Link que a API nova não conhece: pode ser o portal antigo do ativo (QR do veículo); senão, link inválido. */
function LegacyOrInvalid({ token }: { token: string }) {
  const query = useQuery({ queryKey: ["external-portal", "checklist_open", token], queryFn: () => opsApi.getExternalPortal("checklist_open", token), retry: false });
  if (query.isPending) return <FillShell><LoadingScreen /></FillShell>;
  if (query.error) return <FillShell><MessageScreen role="alert" title={INVALID_LINK_TEXT.title} message={INVALID_LINK_TEXT.message} /></FillShell>;
  return <ExtPortalPage scope="checklist_open" token={token} />;
}

/**
 * Tela pública `/checklist/aberto/$token`: formulário por link (terceiro, sem usuário). Link que a API nova
 * não reconhece cai no portal antigo de consulta do ativo, sem regressão.
 */
export function PublicFormPage({ token }: { token: string }) {
  // Comprovante do código por e-mail: só em memória, nunca guardado. A chave da consulta só muda na
  // verificação inicial; trocar o comprovante no meio do preenchimento não pode recarregar a tela.
  const receiptRef = useRef<string | undefined>(undefined);
  const [openReceipt, setOpenReceipt] = useState<string>();
  const [receiptLost, setReceiptLost] = useState(false);
  const [hint, setHint] = useState("o e-mail do destinatário");
  const query = useQuery({
    queryKey: ["public-form", token, openReceipt ?? ""],
    queryFn: ({ signal }) => formLinkApi.open(token, openReceipt, signal),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  if (query.isPending) return <FillShell><LoadingScreen /></FillShell>;
  const view: LinkView = query.error ? viewForOpenError(query.error) : viewForOpen(query.data);

  const verified = (receipt: string, maskedEmail: string) => {
    receiptRef.current = receipt;
    setHint(maskedEmail);
    setReceiptLost(false);
    setOpenReceipt(receipt);
  };

  switch (view.kind) {
    case "ready":
      return <ReadyFill token={token} form={view.form} hint={hint} receiptLost={receiptLost} getReceipt={() => receiptRef.current}
        onReceiptLost={() => setReceiptLost(true)} onVerified={(receipt) => { receiptRef.current = receipt; setReceiptLost(false); }} />;
    case "code_required":
      return <FillShell><CodeGate token={token} hint={view.hint} onVerified={(receipt) => verified(receipt, view.hint)} /><SecureNote /></FillShell>;
    case "terminal":
      return <FillShell><TerminalScreen view={view} /></FillShell>;
    case "unknown":
      return <LegacyOrInvalid token={token} />;
    case "retry":
      return <FillShell><MessageScreen role="alert" title="Não foi possível abrir o formulário" message={view.message}
        action={<Button className="h-14 px-6 text-base" onClick={() => void query.refetch()}>Tentar de novo</Button>} /></FillShell>;
  }
}
