import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { CheckCircle2, Eraser, PenLine } from "lucide-react";
import { Button } from "ui";
import type { FillFile } from "../types";
import type { FileUploads, UploadItem } from "../use-file-uploads";

/** Tamanho interno do quadro (a tela só o escala). */
const WIDTH = 720;
const HEIGHT = 320;

export interface SignatureHandle {
  /** Anexa o que foi desenhado (se houver). Devolve a mensagem de erro, ou undefined. */
  flush(): Promise<string | undefined>;
  hasDrawing(): boolean;
}

interface Props {
  /** Item de assinatura do formulário; sem `item` é a assinatura final de quem responde. */
  item?: UploadItem;
  uploads: FileUploads;
  handleRef: Ref<SignatureHandle>;
  existing: FillFile | undefined;
}

function toPng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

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

/** Quadro de assinatura desenhável (dedo ou mouse), exportado como PNG. */
export function SignaturePad({ item, uploads, handleRef, existing }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [dirty, setDirty] = useState(false);
  const signed = existing !== undefined && existing.status !== "error" && !dirty;

  const reset = () => {
    if (canvas.current) paintWhite(canvas.current);
    setDirty(false);
  };
  useEffect(() => { if (!signed && canvas.current) paintWhite(canvas.current); }, [signed]);

  const point = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - rect.left) * WIDTH) / rect.width, y: ((event.clientY - rect.top) * HEIGHT) / rect.height };
  };

  const flush = useCallback(async (): Promise<string | undefined> => {
    if (!dirty || !canvas.current) return undefined;
    const blob = await toPng(canvas.current);
    if (!blob) return "Não foi possível guardar a assinatura. Limpe e assine de novo.";
    const problem = await uploads.addSignature(blob, item);
    if (!problem) setDirty(false);
    return problem;
  }, [dirty, item, uploads]);

  useImperativeHandle(handleRef, () => ({ flush, hasDrawing: () => dirty }), [flush, dirty]);

  const clear = () => reset();
  const again = () => { if (existing) uploads.remove(existing.id); clear(); };

  if (signed && existing) {
    return <div>
      <div className="flex items-center gap-3 rounded-xl border bg-muted p-4 text-lg"><CheckCircle2 className="size-7 text-status-ok" aria-hidden="true" />Assinatura registrada.</div>
      {existing.status !== "done" ? <p role="status" className="mt-2 text-sm text-muted-foreground">Enviando a assinatura...</p> : null}
      <Button type="button" variant="outline" className="mt-3 h-14 w-full text-base" onClick={again}><PenLine aria-hidden="true" />Assinar novamente</Button>
    </div>;
  }
  return <div>
    <p className="mb-2 text-base text-muted-foreground">Assine com o dedo (ou com o mouse) dentro do quadro.</p>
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
    <Button type="button" variant="outline" className="mt-3 h-14 w-full text-base" disabled={!dirty} onClick={clear}><Eraser aria-hidden="true" />Limpar assinatura</Button>
  </div>;
}
