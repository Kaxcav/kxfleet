import { useState } from "react";
import { Alert, Image, Text, View } from "react-native";

import { pickAttachment } from "../../../lib/mediaFiles";
import { useAppStore } from "../../../store/app";
import { Button, Message } from "../../../ui/components";
import { TEXTOS } from "../../../ui/textos";
import { videoRecordingOffered } from "../../access/appAccess";
import { tokens, useColors } from "../../../ui/theme";
import { canAddMore, isImageType, isVideoType, mediaCountLabel, mediaLimit, mediaMaxMessage, MAX_VIDEO_SECONDS } from "../media";
import type { ItemProps } from "./types";

function describe(file: ItemProps["photos"][number], index: number): string {
  if (file.fileName) return file.fileName;
  if (isVideoType(file.contentType)) return `Vídeo ${index + 1}`;
  if (file.contentType === "application/pdf") return `PDF ${index + 1}`;
  if (!isImageType(file.contentType)) return `Arquivo ${index + 1}`;
  if (file.contentType === "image/png") return "Assinatura";
  return `Foto ${index + 1}`;
}

/** photo, video, attachment, signature e as fotos de evidência de plate_chassis, dentro do cartão do item. */
export function MediaItem({ item, sectionCode, photos, onOpenMedia, onAddFile, onRemoveFile, question }: ItemProps) {
  const colors = useColors();
  const access = useAppStore((state) => state.access);
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const limit = mediaLimit(item);
  const more = canAddMore(item, photos.length);
  const guide = item.config?.guide_image_url;

  const add = async () => {
    setError("");
    // Fluxo por questão: passar do limite abre um diálogo com `Ok` (como na plataforma anterior).
    if (question && !more && item.type !== "signature") {
      Alert.alert("Atenção", mediaMaxMessage(item), [{ text: TEXTOS.ok }]);
      return;
    }
    if (item.type === "video") return onOpenMedia("video");
    if (item.type === "signature") return onOpenMedia("assinatura");
    if (item.type === "attachment") {
      setPicking(true);
      try {
        const file = await pickAttachment(item);
        if (file) onAddFile(file);
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Não foi possível anexar o arquivo.");
      } finally {
        setPicking(false);
      }
      return;
    }
    onOpenMedia("foto");
  };

  const label = item.type === "video"
    ? "Gravar vídeo"
    : item.type === "attachment"
      ? question ? "Selecione um arquivo" : "Escolher arquivo"
      : item.type === "signature"
        ? photos.length ? TEXTOS.assinarNovamente : "Assinar"
        : photos.length ? "Tirar outra foto" : "Tirar foto";
  const canPress = item.type === "signature" || more || Boolean(question);

  // Chave app.video desligada: o item não oferece gravar; arquivos já gravados continuam listados/removíveis.
  const recordingOffered = videoRecordingOffered(item, access);

  return (
    <View style={{ gap: tokens.spacing[2] }}>
      {guide && (item.type === "photo" || item.type === "video" || item.type === "plate_chassis") ? (
        <Image source={{ uri: guide }} accessibilityLabel={`Imagem de referência de ${item.label}`} style={{ width: "100%", height: 160 }} resizeMode="contain" />
      ) : null}
      {item.type === "video" ? <Text style={{ color: colors.mutedForeground }}>Duração máxima: {MAX_VIDEO_SECONDS} segundos.</Text> : null}
      {photos.map((file, index) => (
        <View key={file.id} style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] }}>
          {isImageType(file.contentType) ? (
            <Image source={{ uri: file.uri }} accessibilityLabel={describe(file, index)} style={{ width: 56, height: 56, borderRadius: 4, backgroundColor: colors.muted }} />
          ) : null}
          <Text style={{ flex: 1, color: colors.foreground }} numberOfLines={1}>{describe(file, index)} · {Math.max(1, Math.round(file.bytes / 1024))} KiB</Text>
          <Button label="Remover" testID={`remove-${sectionCode}-${item.code}-${file.id}`} variant="ghost" onPress={() => onRemoveFile(file.id)} />
        </View>
      ))}
      {question && (item.type === "photo" || item.type === "video") ? (
        <Text style={{ color: colors.mutedForeground }}>{item.type === "video" ? "Envie o vídeo" : "Envie a foto"}{limit !== undefined ? ` · ${mediaCountLabel(item, limit)}` : ""}</Text>
      ) : null}
      {question && item.type === "attachment" ? <Text style={{ color: colors.mutedForeground }}>Tamanho máximo: 15MB</Text> : null}
      {limit !== undefined && item.type !== "signature" && !question ? <Text style={{ color: colors.mutedForeground }}>{photos.length} de {limit}</Text> : null}
      {recordingOffered ? (
        <Button label={label} testID={`media-${sectionCode}-${item.code}`} variant="secondary" onPress={() => void add()} loading={picking} disabled={!canPress} />
      ) : (
        <Message text="A gravação de vídeo foi desligada pela sua empresa." />
      )}
      {error ? <Message text={error} error /> : null}
    </View>
  );
}
