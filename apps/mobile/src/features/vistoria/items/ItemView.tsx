import { Image, Text } from "react-native";

import { Card, Message } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { itemClass } from "../itemTypes";
import { MediaItem } from "./MediaItem";
import { AppointmentItem } from "./AppointmentItem";
import { ChoiceItem } from "./ChoiceItem";
import { ConformityItem } from "./ConformityItem";
import { DateTimeItem } from "./DateTimeItem";
import { FreeObjectItem } from "./FreeObjectItem";
import { NumericItem } from "./NumericItem";
import { PlateItem } from "./PlateItem";
import { RatingItem } from "./RatingItem";
import { TextItem } from "./TextItem";
import type { ItemProps } from "./types";

/** Corpo de um item (sem o cartão): o mesmo para as telas por seção e para o fluxo por questão. */
export function ItemBody(props: ItemProps) {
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
      if (item.type === "date_only" || item.type === "date_time" || item.type === "time_only") return <DateTimeItem {...props} />;
      // "Selecionar Placa": lista pesquisável dos veículos da referência + digitação livre.
      if (item.type === "select_plate") return <PlateItem {...props} />;
      // "Ler Placa/Chassi": placa digitada em maiúsculas + foto(s) como evidência (sem OCR offline).
      if (item.type === "plate_chassis") return <><TextItem {...props} /><MediaItem {...props} /></>;
      return <TextItem {...props} />;
    case "appointments":
      return <AppointmentItem {...props} />;
    case "free_object":
      return <FreeObjectItem {...props} />;
    case "media":
      return <MediaItem {...props} />;
    default: {
      const image = item.config?.guide_image_url;
      return image ? <Image source={{ uri: image }} accessibilityLabel={`Imagem de referência de ${item.label}`} style={{ width: "100%", height: 180 }} resizeMode="contain" /> : null;
    }
  }
}

/** Cartão de um item da seção: rótulo, texto de ajuda e o corpo da sua classe de tipo. */
export function ItemView(props: ItemProps) {
  const colors = useColors();
  const { item, error } = props;
  return (
    <Card testID={`item-${item.code}`} style={error ? { borderColor: colors.destructive, borderWidth: 2 } : undefined}>
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size16, fontWeight: tokens.typography.semibold }}>{item.label}{item.required !== false ? " *" : ""}</Text>
      {item.help_text ? <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>{item.help_text}</Text> : null}
      <ItemBody {...props} />
      {error ? <Message text={error} error /> : null}
    </Card>
  );
}
