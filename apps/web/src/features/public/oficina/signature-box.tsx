import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Eraser, PenLine } from "lucide-react";
import { Button } from "ui";
import { ErrorNote } from "../form-fill/layout";
import { FilePicker } from "./file-picker";
import type { Uploads } from "./use-uploads";

/** Tamanho interno do quadro (a tela só o escala). */
const WIDTH = 720;
const HEIGHT = 320;
export const SIGNATURE_SCOPE = "signature";

function paintWhite(canvas: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#ffffff"; // color-literal-ok: o PNG exportado precisa de fundo branco real
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.strokeStyle = "#000000"; // color-literal-ok: traço preto da assinatura
  context.lineWidth = 4;
  context.lineCap = "round";
  context.lineJoin = "round";
  return context;
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/**
 * Assinatura do responsável: desenho com o dedo ou o mouse, e, para quem usa teclado, anexar uma imagem PNG
 * da assinatura. Só vale depois de `Confirmar assinatura`.
 */
export function SignatureBox({ uploads }: { uploads: Uploads }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState<string>();
  const existing = uploads.filesOf(SIGNATURE_SCOPE).find((file) => file.status !== "error");
  const signed = existing !== undefined;

  useEffect(() => { if (!signed && canvas.current) paintWhite(canvas.current); }, [signed]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) * WIDTH) / rect.width, y: ((event.clientY - rect.top) * HEIGHT) / rect.height };
  };

  const clear = () => { if (canvas.current) paintWhite(canvas.current); setDirty(false); setMessage(undefined); };

  const confirm = async () => {
    if (!canvas.current || !dirty) return;
    const blob = await toPng(canvas.current);
    if (!blob) { setMessage("Não foi possível guardar a assinatura. Limpe e assine de novo."); return; }
    const problem = await uploads.addBlob(SIGNATURE_SCOPE, "signature", blob, "assinatura.png");
    setMessage(problem);
    if (!problem) setDirty(false);
  };

  if (signed && existing) {
    return <div>
      <div role="status" className="flex items-center gap-3 rounded-xl border bg-muted p-4 text-lg"><CheckCircle2 className="size-7 text-status-ok" aria-hidden="true" />✓ Assinatura registrada</div>
      {existing.status !== "done" ? <p role="status" className="mt-2 text-sm text-muted-foreground">Enviando a assinatura… {existing.progress}%</p> : null}
      <Button type="button" variant="outline" className="mt-3 h-14 w-full text-base" onClick={() => { uploads.clearScope(SIGNATURE_SCOPE); clear(); }}><PenLine aria-hidden="true" />Assinar novamente</Button>
    </div>;
  }
  return <div>
    <p className="mb-2 text-base text-muted-foreground">Assine aqui com o dedo ou o mouse</p>
    <canvas
      ref={canvas} width={WIDTH} height={HEIGHT} role="img" aria-label="Quadro de assinatura"
      className="block w-full touch-none rounded-xl border-2 border-dashed border-input bg-white"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const context = canvas.current?.getContext("2d");
        if (!context) return;
        const { x, y } = point(event);
        drawing.current = true;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + 0.01, y);
        context.stroke();
        setDirty(true);
      }}
      onPointerMove={(event) => {
        if (!drawing.current) return;
        const context = canvas.current?.getContext("2d");
        if (!context) return;
        const { x, y } = point(event);
        context.lineTo(x, y);
        context.stroke();
      }}
      onPointerUp={() => { drawing.current = false; }}
      onPointerCancel={() => { drawing.current = false; }}
    />
    {message ? <ErrorNote>{message}</ErrorNote> : null}
    <div className="mt-3 grid grid-cols-2 gap-3">
      <Button type="button" variant="outline" className="h-14 text-base" disabled={!dirty} onClick={clear}><Eraser aria-hidden="true" />Limpar</Button>
      <Button type="button" className="h-14 text-base" disabled={!dirty} onClick={() => void confirm()}>Confirmar assinatura</Button>
    </div>
    <div className="mt-4 border-t pt-4">
      <p className="mb-2 text-base text-muted-foreground">Prefere não desenhar? Anexe uma imagem da assinatura.</p>
      <FilePicker uploads={uploads} scope={SIGNATURE_SCOPE} purpose="signature" label="Anexar imagem da assinatura" maxCount={1} multiple={false} />
    </div>
  </div>;
}
