import { useState } from "react";
import { MessageSquare, Send } from "lucide-react";
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Tabs, TabsContent, TabsList, TabsTrigger } from "ui";
import { acquisitionApi, type AcqChannel, type AcqDetail } from "../../../lib/ops/acquisition-api";
import { formatDateTime } from "../../shared/states";
import { CHAT_CHANNELS } from "./acquisition-logic";
import { useAcqAction, useAuthorName } from "./use-acquisition";

/** Três conversas separadas por cotação. Só quem opera (e em cotação não cancelada) escreve. */
export function ChatSection({ detail, canWrite }: { detail: AcqDetail; canWrite: boolean }) {
  const [draft, setDraft] = useState("");
  const author = useAuthorName();
  const send = useAcqAction(detail.id, (value: { channel: AcqChannel; message: string }) => acquisitionApi.addChat(detail.id, value.channel, author, value.message),
    { success: "", error: "Não foi possível enviar a mensagem." }, () => setDraft(""));
  return <Card>
    <CardHeader><CardTitle className="flex items-center gap-2"><MessageSquare className="size-5" aria-hidden="true" />Conversas da compra</CardTitle>
      <CardDescription>Três conversas separadas, para não misturar negociação com o distribuidor, equipe interna e aprovadores.</CardDescription></CardHeader>
    <CardContent>
      <Tabs defaultValue="supplier" onValueChange={() => setDraft("")}>
        <TabsList className="mb-4 flex h-auto flex-wrap justify-start">{CHAT_CHANNELS.map((channel) => <TabsTrigger key={channel.id} value={channel.id}>{channel.label} ({detail.chats.filter((message) => message.channel === channel.id).length})</TabsTrigger>)}</TabsList>
        {CHAT_CHANNELS.map((channel) => {
          const messages = detail.chats.filter((message) => message.channel === channel.id);
          return <TabsContent key={channel.id} value={channel.id}>
            {messages.length === 0 ? <p className="rounded-lg border py-8 text-center text-sm text-muted-foreground">Nenhuma mensagem em {channel.label}.{canWrite ? " Escreva abaixo para começar a conversa." : ""}</p>
              : <ol className="space-y-3">{messages.map((message) => <li key={message.id} className="rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">{message.author}</strong><time className="text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time></div>
                <p className="mt-2 text-sm">{message.message}</p></li>)}</ol>}
            {canWrite ? <form className="mt-4 flex gap-2" onSubmit={(event) => { event.preventDefault(); if (draft.trim() !== "") send.mutate({ channel: channel.id, message: draft.trim() }); }}>
              <Input aria-label={`Mensagem para ${channel.label}`} value={draft} onChange={(event) => setDraft(event.target.value)} placeholder={`Escrever para ${channel.label}…`} />
              <Button type="submit" size="icon" variant="outline" disabled={draft.trim() === "" || send.isPending} aria-label="Enviar mensagem"><Send aria-hidden="true" /></Button>
            </form> : null}
          </TabsContent>;
        })}
      </Tabs>
    </CardContent>
  </Card>;
}
