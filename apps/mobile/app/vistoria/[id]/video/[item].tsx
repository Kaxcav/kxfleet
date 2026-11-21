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
import { permissionCopy } from "../../../../src/features/permissoes/mensagens";
import { ActionBar, Button, Header, Message, PermissionNotice, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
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
  const denied = [cameraPermission, micPermission].some((permission) => permission !== null && !permission.granted && !permission.canAskAgain);
  const blockedCopy = permissionCopy("camera_microfone", { granted, canAskAgain: !denied });

  const save = async (uri: string) => {
    setSaving(true);
    try {
      const target = def ?? { code: item, type: "video", label: item };
      const contentType = contentTypeFromFile(undefined, uri) ?? "video/mp4";
      const file = await captureLocalFile(target, { uri, contentType });
      const draft = await getDraft(id);
      if (!draft) throw new Error(TEXTOS.rascunhoNaoEncontrado);
      await saveDraft(appendMedia(draft, file));
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar o vídeo. Tente gravar de novo.");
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
      setError(reason instanceof Error ? reason.message : "Não foi possível gravar o vídeo. Tente de novo.");
    }
  };

  const stop = () => camera.current?.stopRecording();

  // Chave app.video desligada: rota aberta direto não grava (a câmera nem é montada).
  if (!access.video && !recording) {
    return (
      <Screen>
        <Header title={def?.label ?? "Gravar vídeo"} />
        <Message text="A gravação de vídeo foi desligada pela sua empresa." />
        <Button label={TEXTOS.voltar} variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen
      scroll={false}
      footer={(
        <ActionBar
          secondary={error ? <Message text={error} error /> : undefined}
        >
          {recording
            ? <Button label="Parar gravação" testID="stop-video" variant="danger" large icon="stop-circle" onPress={stop} />
            : <Button label="Iniciar gravação" testID="record-video" large icon="videocam" onPress={() => void start()} loading={saving} disabled={!granted} />}
          <Button label={TEXTOS.cancelar} variant="ghost" icon="close" onPress={() => router.back()} disabled={recording} />
        </ActionBar>
      )}
    >
      <Header title={def?.label ?? "Gravar vídeo"} subtitle="O vídeo é enviado sozinho quando houver internet." />
      <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>{`Até ${MAX_VIDEO_SECONDS} segundos`}</Text>
      {granted ? (
        <CameraView ref={camera} mode="video" videoQuality="720p" accessibilityLabel="Câmera para gravar vídeo" testID="video-camera" style={{ flex: 1, minHeight: 360, borderRadius: tokens.light.radius }} />
      ) : (
        <>
          <PermissionNotice text={blockedCopy.showSettings ? blockedCopy.denied : blockedCopy.why} showSettings={blockedCopy.showSettings} />
          <Button
            label="Permitir câmera e microfone"
            testID="video-permission"
            icon="videocam-outline"
            onPress={() => void Promise.all([requestCamera(), requestMic()])}
          />
        </>
      )}
      {recording ? <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, textAlign: "center" }}>Gravando… {seconds}s de {MAX_VIDEO_SECONDS}s</Text> : null}
    </Screen>
  );
}
