import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Button } from "ui";
import { hasBarcodeDetector } from "../plate-chassis";

interface DetectedBarcode {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}

type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => NativeBarcodeDetector;

interface Props {
  onDetect(value: string): void;
  buttonLabel?: string;
}

function getDetectorConstructor(): BarcodeDetectorConstructor | undefined {
  if (!hasBarcodeDetector()) return undefined;
  const host = globalThis as unknown as { BarcodeDetector?: BarcodeDetectorConstructor };
  return host.BarcodeDetector;
}

/** Leitor opcional de código de barras / QR pela câmera, exibido somente quando o navegador suporta `BarcodeDetector`. */
export function BarcodeScanner({ onDetect, buttonLabel = "Ler código pela câmera" }: Props) {
  const [supported] = useState(() => hasBarcodeDetector());
  const [open, setOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string>();
  const videoRef = useRef<HTMLVideoElement>(null);
  const onDetectRef = useRef(onDetect);

  useEffect(() => {
    onDetectRef.current = onDetect;
  }, [onDetect]);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;

    const stopTracks = () => {
      if (timer !== undefined) window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    const start = async () => {
      const Detector = getDetectorConstructor();
      if (!Detector) {
        setCameraError("Este navegador não suporta leitura automática pela câmera. Digite o código no campo acima.");
        setOpen(false);
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stopTracks();
          return;
        }
        const video = videoRef.current;
        if (!video) {
          stopTracks();
          return;
        }
        video.srcObject = stream;
        await video.play().catch(() => undefined);
        const detector = new Detector();
        let busy = false;
        timer = window.setInterval(() => {
          if (busy || cancelled || !videoRef.current || videoRef.current.readyState < 2) return;
          busy = true;
          detector.detect(videoRef.current).then(
            (codes) => {
              busy = false;
              if (cancelled) return;
              const hit = codes.find((entry) => Boolean(entry.rawValue?.trim()));
              const raw = hit?.rawValue?.trim();
              if (raw) {
                stopTracks();
                setOpen(false);
                onDetectRef.current(raw);
              }
            },
            () => {
              busy = false;
            },
          );
        }, 250);
      } catch {
        if (!cancelled) {
          setCameraError("Não foi possível abrir a câmera. Verifique a permissão do navegador ou digite o código no campo acima.");
          setOpen(false);
        }
        stopTracks();
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [open]);

  if (!supported) return null;

  return <div className="mt-3">
    {open ? <div className="rounded-xl border bg-muted p-3">
      <p className="mb-2 text-sm text-muted-foreground">Aponte a câmera para o código de barras ou QR Code.</p>
      <video ref={videoRef} autoPlay playsInline muted className="max-h-64 w-full rounded-lg bg-background object-cover" />
      <Button type="button" variant="outline" className="mt-3 h-12 w-full text-base" onClick={() => setOpen(false)}>
        <X className="size-5" aria-hidden="true" />Fechar câmera
      </Button>
    </div> : <Button
      type="button"
      variant="outline"
      className="h-12 w-full text-base"
      onClick={() => {
        setCameraError(undefined);
        setOpen(true);
      }}
    >
      <Camera className="size-5" aria-hidden="true" />{buttonLabel}
    </Button>}
    {cameraError ? <p role="alert" className="mt-2 text-sm text-destructive">{cameraError}</p> : null}
  </div>;
}
