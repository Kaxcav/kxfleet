/** COMO FOI O SERVIÇO?: avaliação da oficina (1 a 5 estrelas) depois da O.S. finalizada. */
import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { Button, Label } from "ui";
import { workshopApi, type WorkshopView } from "../../../lib/ops/workshop-api";
import { notify } from "../../shared/notify";
import { formatDateTime } from "../../shared/states";
import { osErrorMessage } from "./os-logic";
import { textareaClass } from "./os-ui";
import { canRate, ratingProblem } from "./os-workshop-logic";

function Stars({ value }: { value: number }) {
  return <span className="inline-flex gap-0.5" role="img" aria-label={`${value} de 5 estrelas`}>{Array.from({ length: 5 }, (_, index) => <Star key={index} className={`size-5 ${index < value ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" />)}</span>;
}

export function WorkshopFeedback({ view, canOperate, onSaved }: { view: WorkshopView; canOperate: boolean; onSaved(): void }) {
  const [stars, setStars] = useState(view.feedback?.stars ?? 0);
  const [comment, setComment] = useState(view.feedback?.comment ?? "");
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState<string>();
  const save = useMutation({
    mutationFn: () => workshopApi.sendFeedback(view.service_order_id, stars, comment.trim()),
    onSuccess: () => { setEditing(false); notify.success("Avaliação registrada."); onSaved(); },
    onError: (error) => notify.errorText(osErrorMessage(error, "Não foi possível enviar a avaliação.")),
  });
  if (!view.has_flow || view.phase !== "completed") return null;
  const form = canRate(view, canOperate) && (editing || !view.feedback);
  return <section aria-label="Avaliação da oficina" className="rounded-lg border p-4">
    <h3 className="text-sm font-semibold tracking-wide">COMO FOI O SERVIÇO?</h3>
    {view.feedback && !form ? <div className="mt-2 space-y-1">
      <Stars value={view.feedback.stars} />
      {view.feedback.comment ? <p className="text-sm">{view.feedback.comment}</p> : null}
      <p className="text-xs text-muted-foreground">Avaliado em <time dateTime={view.feedback.created_at}>{formatDateTime(view.feedback.created_at)}</time></p>
      {canRate(view, canOperate) ? <Button size="sm" variant="outline" onClick={() => setEditing(true)}>Avaliar de novo</Button> : null}
    </div> : null}
    {!view.feedback && !form ? <p className="mt-2 text-sm text-muted-foreground">Esta oficina ainda não foi avaliada.</p> : null}
    {form ? <form className="mt-2 space-y-3" onSubmit={(event) => { event.preventDefault(); const found = ratingProblem(stars); setProblem(found); if (!found) save.mutate(); }}>
      <fieldset><legend className="text-sm">Avaliar com</legend>
        <div className="mt-1 flex gap-1" role="radiogroup" aria-label="Estrelas">{[1, 2, 3, 4, 5].map((value) => <button key={value} type="button" role="radio" aria-checked={stars === value} aria-label={`${value} ${value === 1 ? "estrela" : "estrelas"}`} className="rounded p-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60" onClick={() => setStars(value)}>
          <Star className={`size-7 ${value <= stars ? "fill-current text-status-ok" : "text-muted-foreground"}`} aria-hidden="true" /></button>)}</div>
      </fieldset>
      <div><Label htmlFor="ws-fb-comment">Comentário (opcional)</Label><textarea id="ws-fb-comment" rows={2} maxLength={1000} className={`${textareaClass} mt-2`} value={comment} onChange={(event) => setComment(event.target.value)} /></div>
      {problem ? <p className="text-sm text-status-fail" role="alert">{problem}</p> : null}
      <div className="flex gap-2"><Button type="submit" disabled={save.isPending}>{save.isPending ? "Enviando..." : "Enviar avaliação"}</Button>{editing ? <Button type="button" variant="ghost" onClick={() => setEditing(false)}>Cancelar</Button> : null}</div>
    </form> : null}
  </section>;
}
