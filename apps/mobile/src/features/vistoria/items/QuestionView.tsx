import { Image, Text, View } from "react-native";

import { Card, Message } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { isPresentationType } from "../flow";
import { itemClass } from "../itemTypes";
import { ChoiceItem } from "./ChoiceItem";
import { ItemBody } from "./ItemView";
import { QuestionChoice } from "./QuestionChoice";
import type { ItemProps } from "./types";

/** Imagem de apoio (config.guide_image_url) acima do título, quando o item tem uma. */
function Support({ item }: Pick<ItemProps, "item">) {
  const image = item.config?.guide_image_url;
  return image ? <Image source={{ uri: image }} accessibilityLabel={`Imagem de referência de ${item.label}`} style={{ width: "100%", height: 180 }} resizeMode="contain" /> : null;
}

/** Introdução / Conclusão: tela de apresentação (imagem + título + descrição), sem resposta. */
export function PresentationView({ item }: Pick<ItemProps, "item">) {
  const colors = useColors();
  return (
    <Card>
      <Support item={item} />
      <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold }}>{item.label}</Text>
      {item.help_text ? <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16, lineHeight: 24 }}>{item.help_text}</Text> : null}
    </Card>
  );
}

/** Uma questão por tela: imagem de apoio, título (20 px, `*` se obrigatória), descrição e o corpo do tipo. */
export function QuestionView(props: ItemProps) {
  const colors = useColors();
  const { item, error } = props;
  if (isPresentationType(item)) return <PresentationView item={item} />;
  const cls = itemClass(item);
  return (
    <Card style={error ? { borderColor: colors.destructive, borderWidth: 2 } : undefined}>
      <Support item={item} />
      <View style={{ gap: tokens.spacing[1] }}>
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 20, fontWeight: tokens.typography.semibold }}>
          {item.label}{item.required !== false ? " *" : ""}
        </Text>
        {item.help_text ? <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>{item.help_text}</Text> : null}
      </View>
      {cls === "single_choice" ? <QuestionChoice {...props} /> : cls === "multiple_choice" ? <ChoiceItem {...props} /> : <ItemBody {...props} />}
      {error ? <Message text={error} error /> : null}
    </Card>
  );
}
