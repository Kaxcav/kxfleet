import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
import { Button } from "ui";
import { ErrorNote, FillCard } from "../form-fill/layout";
import { friendlyMessage, workshopPublicApi } from "./api";
import type { ChatMessage } from "./types";

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

/** Conversa com a empresa. A empresa só aparece como "Empresa": nunca o nome de quem escreveu. */
export function ChatPanel({ token, initial, limit, onClose }: { token: string; initial: ChatMessage[]; limit: number; onClose(): void }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const bottom = useRef<HTMLLIElement>(null);
  const query = useQuery({
    queryKey: ["oficina-chat", token],
    queryFn: async () => (await workshopPublicApi.chat(token)).messages,
    initialData: initial,
    refetchInterval: 60_000,
    retry: false,
  });
  const send = useMutation({
    mutationFn: () => workshopPublicApi.sendChat(token, text.trim()),
    onSuccess: (message) => {
      setText("");
      queryClient.setQueryData<ChatMessage[]>(["oficina-chat", token], (current) => [...(current ?? []), message]);
    },
  });
  const messages = query.data ?? [];
  useEffect(() => { bottom.current?.scrollIntoView({ block: "nearest" }); }, [messages.length]);

  return <FillCard className="mb-3" >
    <section aria-label="Conversa com a empresa">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Conversa com a empresa</h2>
        <Button type="button" variant="outline" className="h-11" onClick={onClose}>Fechar</Button>
      </div>
      {messages.length === 0 ? <p className="mt-3 text-base text-muted-foreground">Ainda não há mensagens. Escreva abaixo se tiver alguma dúvida.</p> : <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto" aria-live="polite">
        {messages.map((message) => <li key={message.id} className={`max-w-[90%] rounded-xl border p-3 text-base ${message.from === "workshop" ? "ml-auto bg-primary/10" : "bg-muted"}`}>
          <p className="text-sm font-medium text-muted-foreground">{message.from === "workshop" ? "Você" : "Empresa"} · {formatWhen(message.created_at)}</p>
          <p className="mt-1 whitespace-pre-wrap break-words">{message.text}</p>
        </li>)}
        <li ref={bottom} aria-hidden="true" />
      </ol>}
      <form className="mt-3" onSubmit={(event) => { event.preventDefault(); if (text.trim() && !send.isPending) send.mutate(); }}>
        <label htmlFor="chat-text" className="text-base font-medium">Sua mensagem</label>
        <textarea id="chat-text" rows={3} maxLength={limit} value={text} onChange={(event) => setText(event.target.value)}
          className="mt-1 w-full rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        {send.error ? <ErrorNote>{friendlyMessage(send.error, "Não foi possível enviar a mensagem. Tente de novo.")}</ErrorNote> : null}
        <Button type="submit" className="mt-2 h-12 w-full text-base" disabled={!text.trim() || send.isPending}><Send aria-hidden="true" />{send.isPending ? "Enviando…" : "Enviar mensagem"}</Button>
      </form>
    </section>
  </FillCard>;
}
