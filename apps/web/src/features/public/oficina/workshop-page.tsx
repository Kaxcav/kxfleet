import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "ui";
import { FillCard, FillShell, MessageScreen, SecureNote } from "../form-fill/layout";
import { isLinkGone, workshopPublicApi } from "./api";
import { ChatPanel } from "./chat-panel";
import { DiagnosticScreen } from "./diagnostic-screen";
import { ExecutionScreen } from "./execution-screen";
import { OsHeader } from "./header";
import { screenForPhase } from "./logic";
import type { PublicAppointment, PublicState } from "./types";
import { useSession } from "./use-session";
import { DoneScreen, WaitingScreen } from "./waiting-screen";

/** Uma só mensagem para link inexistente, vencido ou cancelado (o servidor também responde igual a todos). */
export const GONE_TEXT = {
  title: "Este link não está mais valendo",
  message: "Peça um novo link a quem enviou.",
} as const;

function Loaded({ token, state, patchState, onRefresh }: {
  token: string; state: PublicState; patchState(update: (current: PublicState) => PublicState): void; onRefresh(): void;
}) {
  const session = useSession(token, state);
  const [chatOpen, setChatOpen] = useState(false);
  const screen = screenForPhase(state.phase);
  const addAppointment = (appointment: PublicAppointment) => patchState((current) => ({ ...current, appointments: [...current.appointments, appointment] }));
  return <>
    <OsHeader state={state} unread={0} onChat={() => setChatOpen((open) => !open)} />
    {chatOpen ? <ChatPanel token={token} initial={state.chat} limit={state.limits.chat_text} onClose={() => setChatOpen(false)} /> : null}
    {screen === "diagnostic" ? <DiagnosticScreen token={token} state={state} session={session} onRefresh={onRefresh} onAppointmentAdded={addAppointment} /> : null}
    {screen === "waiting" ? <WaitingScreen state={state} /> : null}
    {screen === "execution" ? <ExecutionScreen token={token} state={state} session={session} patchState={patchState} onRefresh={onRefresh} /> : null}
    {screen === "done" ? <DoneScreen state={state} /> : null}
  </>;
}

/** Página pública da oficina: abre pelo link, sem login. Uma tela por fase, conforme o que o servidor devolve. */
export function WorkshopPublicPage({ token }: { token: string }) {
  const queryClient = useQueryClient();
  const key = ["oficina", token] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => workshopPublicApi.state(token),
    retry: (count, error) => !isLinkGone(error) && count < 2,
    // Na fase de regulação a tela espera a resposta do cliente: confere de tempos em tempos.
    refetchInterval: (current) => (current.state.data?.phase === "regulation" ? 60_000 : false),
    refetchOnWindowFocus: true,
  });

  if (query.isPending) return <FillShell><FillCard className="my-auto text-center"><div role="status" aria-live="polite" className="py-8 text-lg text-muted-foreground">Abrindo a O.S.…</div></FillCard></FillShell>;
  if (query.error && !query.data) {
    if (isLinkGone(query.error)) return <FillShell><MessageScreen role="alert" title={GONE_TEXT.title} message={GONE_TEXT.message} /></FillShell>;
    return <FillShell><MessageScreen role="alert" title="Não foi possível abrir agora" message="Confira a conexão com a internet e tente de novo."
      action={<Button className="h-14 px-6 text-base" onClick={() => void query.refetch()}>Tentar de novo</Button>} /></FillShell>;
  }
  const state = query.data;
  if (!state) return null;
  const patchState = (update: (current: PublicState) => PublicState) => queryClient.setQueryData<PublicState>(key, (current) => (current ? update(current) : current));
  return <FillShell company={{ name: state.order.tenant_name }}>
    <Loaded key={`${state.phase}:${state.quote?.version ?? 0}`} token={token} state={state} patchState={patchState} onRefresh={() => void query.refetch()} />
    <SecureNote subject="esta Ordem de Serviço" />
  </FillShell>;
}
