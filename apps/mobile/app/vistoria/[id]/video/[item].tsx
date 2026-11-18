import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { contentTypeFromFile, MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS } from "../../../../src/features/vistoria/media";
import { appendMedia } from "../../../../src/features/vistoria/mediaDraft";
import { flattenItems } from "../../../../src/features/vistoria/path";
import { useAppStore } from "../../../../src/store/app";
import { captureLocalFile } from "../../../../src/lib/mediaFiles";
import type { TemplateItem } from "../../../../src/types";
import { Button, Header, Message, Screen } from "../../../../src/ui/components";
import { tokens, useColors } from "../../../../src/ui/theme";

export default function VideoScreen() {
  const { id, item } = useLocalSearchParams<{ id: string; item: string }>();
  const router = useRouter();
  const colors = useColors();
  const camera = useRef<CameraView>(null);
  const [cameraPermission, requestCamera] = useCameraPermissions();
  const [micPermission, requestMic] = useMicrophonePermissions();
  const [def, setDef] = useState<TemplateItem>();
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    void getDraft(id).then((draft) => setDef(draft ? flattenItems(draft.schema).find((entry) => entry.item.code === item)?.item : undefined));
  }, [id, item]);

  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const access = useAppStore((state) => state.access);
  const granted = Boolean(cameraPermission?.granted && micPermission?.granted);

  const save = async (uri: string) => {
    setSaving(true);
    try {
      const target = def ?? { code: item, type: "video", label: item };
      const contentType = contentTypeFromFile(undefined, uri) ?? "video/mp4";
      const file = await captureLocalFile(target, { uri, contentType });
      const draft = await getDraft(id);
      if (!draft) throw new Error("O rascunho não foi encontrado.");
      await saveDraft(appendMedia(draft, file));
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar o vídeo.");
    } finally {
      setSaving(false);
    }
  };

  const start = async () => {
    if (!camera.current || recording) return;
    setError("");
    setSeconds(0);
    setRecording(true);
    try {
      // maxDuration e maxFileSize encerram a gravação sozinhos nos limites do servidor (60 s / 50 MiB).
      const result = await camera.current.recordAsync({ maxDuration: MAX_VIDEO_SECONDS, maxFileSize: MAX_VIDEO_BYTES });
      setRecording(false);
      if (result?.uri) await save(result.uri);
    } catch (reason) {
      setRecording(false);
      setError(reason instanceof Error ? reason.message : "Não foi possível gravar o vídeo.");
    }
  };

  const stop = () => camera.current?.stopRecording();

  // Chave app.video desligada: rota aberta direto não grava (a câmera nem é montada).
  if (!access.video && !recording) {
    return (
      <Screen>
        <Header title={def?.label ?? "Gravar vídeo"} />
        <Message text="A gravação de vídeo foi desligada pela sua empresa." />
        <Button label="Voltar" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen scroll={false}>
      <Header title={def?.label ?? "Gravar vídeo"} subtitle={`Até ${MAX_VIDEO_SECONDS} segundos. O vídeo é enviado quando houver conexão.`} />
      {granted ? (
        <CameraView ref={camera} mode="video" videoQuality="720p" accessibilityLabel="Câmera para gravar vídeo" testID="video-camera" style={{ flex: 1, minHeight: 360, borderRadius: tokens.light.radius }} />
      ) : (
        <Button
          label="Permitir câmera e microfone"
          testID="video-permission"
          onPress={() => void Promise.all([requestCamera(), requestMic()])}
        />
      )}
      {recording ? <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, textAlign: "center" }}>Gravando… {seconds}s de {MAX_VIDEO_SECONDS}s</Text> : null}
      {error ? <Message text={error} error /> : null}
      {recording
        ? <Button label="Parar gravação" testID="stop-video" variant="danger" onPress={stop} />
        : <Button label="Iniciar gravação" testID="record-video" onPress={() => void start()} loading={saving} disabled={!granted} />}
      <Button label="Cancelar" variant="secondary" onPress={() => router.back()} disabled={recording} />
    </Screen>
  );
}
