import { CameraView, useCameraPermissions, type CameraCapturedPicture } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { v7 as uuidv7 } from "uuid";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { GuideOverlay } from "../../../../src/features/vistoria/items/GuideOverlay";
import { mediaLimit, photoGuideFor } from "../../../../src/features/vistoria/media";
import { appendMedia } from "../../../../src/features/vistoria/mediaDraft";
import { flattenItems } from "../../../../src/features/vistoria/path";
import { base64ToBytes, sha256Bytes } from "../../../../src/lib/binary";
import type { CapturedPhoto, TemplateItem } from "../../../../src/types";
import { permissionCopy } from "../../../../src/features/permissoes/mensagens";
import { Button, Header, Message, PermissionNotice, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
import { tokens } from "../../../../src/ui/theme";

export default function PhotoScreen() {
  const { id, item } = useLocalSearchParams<{ id: string; item: string }>();
  const router = useRouter();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [def, setDef] = useState<TemplateItem>();
  const [count, setCount] = useState(0);

  useEffect(() => {
    void getDraft(id).then((draft) => {
      if (!draft) return;
      setDef(flattenItems(draft.schema).find((entry) => entry.item.code === item)?.item);
      setCount(draft.photos.filter((photo) => photo.itemCode === item).length);
    });
  }, [id, item]);

  // Guia de enquadramento só existe nos itens de foto; a foto de evidência de NOK não tem.
  const guide = def ? photoGuideFor(def) : undefined;
  const limit = def ? mediaLimit(def) : undefined;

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
      if (!result.base64) throw new Error("Não foi possível preparar a foto. Tente tirar de novo.");
      const bytes = base64ToBytes(result.base64);
      const draft = await getDraft(id);
      if (!draft) throw new Error(TEXTOS.rascunhoNaoEncontrado);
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
      // Confere tamanho (2 MiB) e media_limit antes de aceitar.
      await saveDraft(appendMedia(draft, photo));
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar a foto. Tente tirar de novo.");
    } finally {
      setSaving(false);
    }
  };

  const title = def && def.type !== "ok_nok" && def.type !== "ok_nok_na" ? def.label : "Foto do problema encontrado";
  const copy = permissionCopy("camera_foto", permission ? { granted: permission.granted, canAskAgain: permission.canAskAgain } : undefined);
  return (
    <Screen scroll={false}>
      <Header title={title} subtitle={limit ? `Foto ${count + 1} de ${limit}. Ela é enviada sozinha quando houver internet.` : "Ela é enviada sozinha quando houver internet."} />
      {permission?.granted ? (
        <View style={{ flex: 1, minHeight: 360 }}>
          <CameraView ref={camera} accessibilityLabel="Câmera para foto" testID="photo-camera" style={{ flex: 1, borderRadius: tokens.light.radius }} />
          {guide ? <GuideOverlay caption={guide.caption} aspect={guide.aspect} /> : null}
        </View>
      ) : (
        <>
          <PermissionNotice text={permission && !permission.canAskAgain ? copy.denied : copy.why} showSettings={copy.showSettings} />
          <Button label="Permitir câmera" testID="camera-permission" onPress={() => void requestPermission()} />
        </>
      )}
      {error ? <Message text={error} error /> : null}
      <Button label="Tirar foto" testID="capture-photo" onPress={() => void capture()} loading={saving} disabled={!permission?.granted} />
      <Button label={TEXTOS.cancelar} variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}
