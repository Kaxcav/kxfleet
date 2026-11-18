/** Conversa com a oficina: a mensagem é interna por padrão; para a oficina ver, a pessoa marca isso antes de enviar. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Eye, Lock } from "lucide-react";
import { Badge, Button, Checkbox, EmptyState, Label } from "ui";
import { workshopApi, type WorkshopChatMessage } from "../../../lib/ops/workshop-api";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { osErrorMessage } from "./os-logic";
import { textareaClass } from "./os-ui";
import { CHAT_MAX, chatAudienceNotice, chatProblem } from "./os-workshop-logic";

export function WorkshopChat({ orderId, messages, canOperate, onSent }: { orderId: string; messages: readonly WorkshopChatMessage[]; canOperate: boolean; onSent(): void }) {
  const [text, setText] = useState("");
  const [visible, setVisible] = useState(false);
  const [problem, setProblem] = useState<string>();
  const send = useMutation({
    mutationFn: () => workshopApi.sendChat(orderId, text.trim(), visible),
    onSuccess: () => { setText(""); setVisible(false); setProblem(undefined); onSent(); },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível enviar a mensagem.")),
  });
  const submit = () => {
    const found = chatProblem(text);
    setProblem(found);
    if (!found) send.mutate();
  };
  return <section aria-label="Conversa com a oficina" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">CONVERSA COM A OFICINA</h3>
    {messages.length === 0 ? <EmptyState icon={Lock} title="Nenhuma mensagem" description="Esta O.S. ainda não tem mensagens." /> : <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto">{messages.map((message) => <li key={message.id} className="rounded-md border p-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-2"><strong>{message.sender}</strong><Badge variant="outline">{message.role}</Badge>
          {message.from_workshop ? null : message.visible_to_workshop ? <Badge variant="secondary"><Eye aria-hidden="true" />A oficina vê</Badge> : <Badge variant="outline"><Lock aria-hidden="true" />Interna</Badge>}</span>
        <time className="text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
      </div>
      <p className="mt-1 whitespace-pre-wrap">{message.text}</p>
    </li>)}</ol>}
    {canOperate ? <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <div><Label htmlFor="ws-chat-text">Mensagem</Label><textarea id="ws-chat-text" rows={3} maxLength={CHAT_MAX} className={`${textareaClass} mt-2`} value={text} onChange={(event) => setText(event.target.value)} /></div>
      <div className={`rounded-md border-2 p-3 ${visible ? "border-status-warn bg-muted/40" : "border-input"}`}>
        <div className="flex items-center gap-2"><Checkbox id="ws-chat-visible" checked={visible} onCheckedChange={(checked) => setVisible(checked === true)} /><Label htmlFor="ws-chat-visible" className="font-semibold">Mostrar para a oficina</Label></div>
        <p className="mt-1 text-sm" role="status">{chatAudienceNotice(visible)}</p>
      </div>
      {problem ? <p className="text-sm text-status-fail" role="alert">{problem}</p> : null}
      <Button type="submit" disabled={send.isPending}>{send.isPending ? "Enviando..." : visible ? "Enviar para a oficina" : "Enviar mensagem interna"}</Button>
    </form> : null}
  </section>;
}
