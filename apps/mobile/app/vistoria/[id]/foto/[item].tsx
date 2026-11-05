import { CameraView, useCameraPermissions, type CameraCapturedPicture } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { Platform } from "react-native";
import { v7 as uuidv7 } from "uuid";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { base64ToBytes, sha256Bytes } from "../../../../src/lib/binary";
import type { CapturedPhoto } from "../../../../src/types";
import { Button, Header, Message, Screen } from "../../../../src/ui/components";
import { tokens } from "../../../../src/ui/theme";

export default function PhotoScreen() {
  const { id, item } = useLocalSearchParams<{ id: string; item: string }>();
  const router = useRouter();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const capture = async () => {
    if (!camera.current) return;
    setSaving(true);
    setError("");
    try {
      const picture: CameraCapturedPicture = await camera.current.takePictureAsync({ quality: 0.9, base64: false });
      const longest = Math.max(picture.width, picture.height);
      const actions = longest > 1600
        ? [picture.width >= picture.height ? { resize: { width: 1600 } } : { resize: { height: 1600 } }]
        : [];
      const format = Platform.OS === "android" ? SaveFormat.WEBP : SaveFormat.JPEG;
      const result = await manipulateAsync(picture.uri, actions, { compress: 0.8, format, base64: true });
      if (!result.base64) throw new Error("Não foi possível preparar os bytes da foto.");
      const bytes = base64ToBytes(result.base64);
      if (bytes.byteLength > 2 * 1024 * 1024) throw new Error("A foto excedeu 2 MiB. Tire uma nova foto com menos detalhes.");
      const draft = await getDraft(id);
      if (!draft) throw new Error("O rascunho não foi encontrado.");
      const contentType = Platform.OS === "android" ? "image/webp" as const : "image/jpeg" as const;
      const photo: CapturedPhoto = {
        id: uuidv7(),
        itemCode: item,
        uri: `data:${contentType};base64,${result.base64}`,
        bytes: bytes.byteLength,
        sha256: await sha256Bytes(bytes),
        contentType,
        takenAt: new Date().toISOString(),
      };
      await saveDraft({ ...draft, photos: [...draft.photos, photo], updatedAt: new Date().toISOString() });
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a foto.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen scroll={false}>
      <Header title="Foto da não conformidade" subtitle="A imagem será comprimida e enviada quando houver conexão." />
      {permission?.granted ? (
        <CameraView ref={camera} accessibilityLabel="Câmera para foto da não conformidade" testID="photo-camera" style={{ flex: 1, minHeight: 360, borderRadius: tokens.light.radius }} />
      ) : (
        <Button label="Permitir câmera" testID="camera-permission" onPress={() => void requestPermission()} />
      )}
      {error ? <Message text={error} error /> : null}
      <Button label="Capturar foto" testID="capture-photo" onPress={() => void capture()} loading={saving} disabled={!permission?.granted} />
      <Button label="Cancelar" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
