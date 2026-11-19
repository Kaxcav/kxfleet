/** Conversa da O.S.: a mensagem é interna por padrão; para a oficina ver, exige link da oficina ativo e marcação explícita. */
import { useId, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ExternalLink, Eye, Lock } from "lucide-react";
import { Badge, Button, Checkbox, EmptyState, Label } from "ui";
import { workshopApi, type WorkshopChatMessage } from "../../../lib/ops/workshop-api";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { osErrorMessage } from "./os-logic";
import { textareaClass } from "./os-ui";
import { canSendToWorkshop, CHAT_MAX, chatAudienceNotice, chatProblem } from "./os-workshop-logic";

export interface WorkshopChatProps {
  orderId: string;
  messages: readonly WorkshopChatMessage[];
  canOperate: boolean;
  onSent(): void;
  /** Se a O.S. já tem link/fluxo da oficina externa. Sem link, só mensagens internas estão liberadas. */
  hasWorkshopLink?: boolean;
  cancelled?: boolean;
  /** Atalho para abrir o detalhe da O.S. quando a pessoa quer gerar o link da oficina. */
  onOpenDetail?: () => void;
  showHeading?: boolean;
}

export function WorkshopChat({
  orderId,
  messages,
  canOperate,
  onSent,
  hasWorkshopLink = true,
  cancelled = false,
  onOpenDetail,
  showHeading = true,
}: WorkshopChatProps) {
  const textId = useId();
  const visibleId = useId();
  const reasonId = useId();
  const [text, setText] = useState("");
  const [visible, setVisible] = useState(false);
  const allowWorkshop = canSendToWorkshop({ hasWorkshopLink, cancelled });
  const effectiveVisible = allowWorkshop ? visible : false;
  const liveProblem = chatProblem(text);

  const send = useMutation({
    mutationFn: () => workshopApi.sendChat(orderId, text.trim(), effectiveVisible),
    onSuccess: () => {
      setText("");
      setVisible(false);
      notify.success(effectiveVisible ? "Mensagem enviada para a oficina." : "Mensagem interna registrada na O.S.");
      onSent();
    },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível enviar a mensagem.")),
  });

  const submit = () => {
    if (liveProblem || send.isPending) return;
    send.mutate();
  };

  return (
    <section aria-label="Conversa da O.S." className={showHeading ? "rounded-lg border p-4" : "space-y-3"}>
      {showHeading ? <h3 className="text-sm font-semibold tracking-wide">CONVERSA DA O.S.</h3> : null}
      {messages.length === 0 ? (
        <EmptyState
          icon={Lock}
          title="Nenhuma mensagem"
          description={
            hasWorkshopLink
              ? "Esta O.S. ainda não tem mensagens."
              : "Ainda não há mensagens. Para falar com a oficina, gere o link da oficina no detalhe da O.S. — ou registre abaixo uma mensagem interna para a equipe."
          }
        />
      ) : (
        <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto">
          {messages.map((message) => (
            <li key={message.id} className="rounded-md border p-2 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <strong>{message.sender}</strong>
                  <Badge variant="outline">{message.role}</Badge>
                  {message.from_workshop ? null : message.visible_to_workshop ? (
                    <Badge variant="secondary"><Eye aria-hidden="true" />A oficina vê</Badge>
                  ) : (
                    <Badge variant="outline"><Lock aria-hidden="true" />Interna</Badge>
                  )}
                </span>
                <time className="text-xs text-muted-foreground" dateTime={message.created_at}>{formatDateTime(message.created_at)}</time>
              </div>
              <p className="mt-1 whitespace-pre-wrap">{message.text}</p>
            </li>
          ))}
        </ol>
      )}
      {canOperate ? (
        <form className="mt-4 space-y-3" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <div>
            <Label htmlFor={textId}>Nova mensagem</Label>
            <textarea
              id={textId}
              rows={3}
              maxLength={CHAT_MAX}
              placeholder="Escreva uma observação para a equipe ou mensagem para a oficina…"
              className={`${textareaClass} mt-2`}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
          <div className={`rounded-md border-2 p-3 ${effectiveVisible ? "border-status-warn bg-muted/40" : "border-input"}`}>
            <div className="flex items-center gap-2">
              <Checkbox
                id={visibleId}
                checked={effectiveVisible}
                disabled={!allowWorkshop}
                onCheckedChange={(checked) => setVisible(checked === true)}
              />
              <Label htmlFor={visibleId} className="font-semibold">Mostrar para a oficina</Label>
            </div>
            <p className="mt-1 text-sm text-muted-foreground" role="status">
              {chatAudienceNotice(effectiveVisible, { hasWorkshopLink, cancelled })}
            </p>
            {!hasWorkshopLink && !cancelled && onOpenDetail ? (
              <Button type="button" variant="outline" size="xs" className="mt-2" onClick={onOpenDetail}>
                <ExternalLink aria-hidden="true" />Gerar link da oficina no detalhe da O.S.
              </Button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {liveProblem ? (
              <span id={reasonId} className="text-xs text-muted-foreground" role="status">{liveProblem}</span>
            ) : <span />}
            <Button
              type="submit"
              disabled={send.isPending || Boolean(liveProblem)}
              aria-describedby={liveProblem ? reasonId : undefined}
              title={liveProblem}
            >
              {send.isPending ? "Enviando..." : effectiveVisible ? "Enviar para a oficina" : "Enviar mensagem interna"}
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Seu perfil é de consulta: apenas gestores e administradores podem enviar mensagens nesta conversa.
        </p>
      )}
    </section>
  );
}
