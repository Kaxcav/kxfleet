import { Image, Text } from "react-native";

import { Card, Message } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { itemClass } from "../itemTypes";
import { AppointmentItem } from "./AppointmentItem";
import { ChoiceItem } from "./ChoiceItem";
import { ConformityItem } from "./ConformityItem";
import { DateTimeItem } from "./DateTimeItem";
import { FreeObjectItem } from "./FreeObjectItem";
import { NumericItem } from "./NumericItem";
import { RatingItem } from "./RatingItem";
import { TextItem } from "./TextItem";
import type { ItemProps } from "./types";

function Body(props: ItemProps) {
  const { item } = props;
  switch (itemClass(item)) {
    case "conformity":
      return <ConformityItem {...props} />;
    case "single_choice":
    case "multiple_choice":
      return <ChoiceItem {...props} />;
    case "numeric":
      return item.type === "rating" ? <RatingItem {...props} /> : <NumericItem {...props} />;
    case "text":
      return item.type === "date_only" || item.type === "date_time" || item.type === "time_only"
        ? <DateTimeItem {...props} />
        : <TextItem {...props} />;
    case "appointments":
      return <AppointmentItem {...props} />;
    case "free_object":
      return <FreeObjectItem {...props} />;
    case "media":
      if (item.type === "photo" || item.type === "signature") return <Message text="Este item é registrado na etapa de evidências da vistoria." />;
      return (
        <Message text={`A captura de ${item.type === "video" ? "vídeo" : "anexo"} ainda não está disponível no app. Isso não bloqueia o envio da vistoria.`} />
      );
    default: {
      const image = item.config?.guide_image_url;
      return image ? <Image source={{ uri: image }} accessibilityLabel={`Imagem de referência de ${item.label}`} style={{ width: "100%", height: 180 }} resizeMode="contain" /> : null;
    }
  }
}

/** Cartão de um item da seção: rótulo, texto de ajuda e o corpo da sua classe de tipo. */
export function ItemView(props: ItemProps) {
  const colors = useColors();
  const { item } = props;
  return (
    <Card>
      <Text style={{ color: colors.foreground, fontSize: tokens.typography.size16, fontWeight: tokens.typography.semibold }}>{item.label}</Text>
      {item.help_text ? <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>{item.help_text}</Text> : null}
      <Body {...props} />
    </Card>
  );
}
