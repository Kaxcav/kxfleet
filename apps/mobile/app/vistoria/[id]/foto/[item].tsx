import { CameraView, useCameraPermissions, type CameraCapturedPicture } from "expo-camera";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Image, Platform, View } from "react-native";
import { v7 as uuidv7 } from "uuid";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { GuideOverlay } from "../../../../src/features/vistoria/items/GuideOverlay";
import { mediaLimit, photoGuideFor } from "../../../../src/features/vistoria/media";
import { appendMedia } from "../../../../src/features/vistoria/mediaDraft";
import { flattenItems } from "../../../../src/features/vistoria/path";
import { base64ToBytes, sha256Bytes } from "../../../../src/lib/binary";
import type { CapturedPhoto, TemplateItem } from "../../../../src/types";
import { permissionCopy } from "../../../../src/features/permissoes/mensagens";
import { ActionBar, Button, Header, Message, PermissionNotice, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
import { tokens, useColors } from "../../../../src/ui/theme";

export default function PhotoScreen() {
  const { id, item } = useLocalSearchParams<{ id: string; item: string }>();
  const router = useRouter();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [def, setDef] = useState<TemplateItem>();
  const [count, setCount] = useState(0);
  // Foto já tirada e preparada, esperando a pessoa decidir entre "Usar foto" e "Tirar outra".
  const [shot, setShot] = useState<{ base64: string; contentType: "image/webp" | "image/jpeg" }>();
  const colors = useColors();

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

  /** Tira a foto e prepara (reduz e comprime), mas só guarda quando a pessoa toca em "Usar foto". */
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
      setShot({ base64: result.base64, contentType: Platform.OS === "android" ? "image/webp" : "image/jpeg" });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar a foto. Tente tirar de novo.");
    } finally {
      setSaving(false);
    }
  };

  const saveShot = async () => {
    if (!shot) return;
    setSaving(true);
    setError("");
    try {
      const bytes = base64ToBytes(shot.base64);
      const draft = await getDraft(id);
      if (!draft) throw new Error(TEXTOS.rascunhoNaoEncontrado);
      const photo: CapturedPhoto = {
        id: uuidv7(),
        itemCode: item,
        uri: `data:${shot.contentType};base64,${shot.base64}`,
        bytes: bytes.byteLength,
        sha256: await sha256Bytes(bytes),
        contentType: shot.contentType,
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
  if (shot) {
    return (
      <Screen
        scroll={false}
        footer={(
          <ActionBar
            label="Usar foto"
            icon="checkmark"
            testID="use-photo"
            onPress={() => void saveShot()}
            loading={saving}
            secondary={(
              <>
                {error ? <Message text={error} error /> : null}
                <Button label="Tirar outra" testID="retake-photo" variant="secondary" icon="camera-reverse-outline" onPress={() => { setShot(undefined); setError(""); }} disabled={saving} />
              </>
            )}
          />
        )}
      >
        <Header title="Conferir a foto" subtitle="Está nítida e mostra o que precisa? Então toque em Usar foto." />
        <Image
          testID="photo-preview"
          accessibilityLabel="Prévia da foto tirada"
          source={{ uri: `data:${shot.contentType};base64,${shot.base64}` }}
          resizeMode="contain"
          style={{ flex: 1, minHeight: 320, borderRadius: tokens.light.radius, backgroundColor: colors.muted }}
        />
      </Screen>
    );
  }

  return (
    <Screen
      scroll={false}
      footer={(
        <ActionBar
          label="Tirar foto"
          icon="camera"
          testID="capture-photo"
          onPress={() => void capture()}
          loading={saving}
          disabled={!permission?.granted}
          secondary={(
            <>
              {error ? <Message text={error} error /> : null}
              <Button label={TEXTOS.cancelar} variant="ghost" icon="close" onPress={() => router.back()} />
            </>
          )}
        />
      )}
    >
      <Header title={title} subtitle={limit ? `Foto ${count + 1} de ${limit}. Ela é enviada sozinha quando houver internet.` : "Ela é enviada sozinha quando houver internet."} />
      {permission?.granted ? (
        <View style={{ flex: 1, minHeight: 360 }}>
          <CameraView ref={camera} accessibilityLabel="Câmera para foto" testID="photo-camera" style={{ flex: 1, borderRadius: tokens.light.radius }} />
          {guide ? <GuideOverlay caption={guide.caption} aspect={guide.aspect} /> : null}
        </View>
      ) : (
        <>
          <PermissionNotice text={permission && !permission.canAskAgain ? copy.denied : copy.why} showSettings={copy.showSettings} />
          <Button label="Permitir câmera" testID="camera-permission" icon="camera-outline" onPress={() => void requestPermission()} />
        </>
      )}
    </Screen>
  );
}
