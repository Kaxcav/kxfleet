import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";

import { getDraft, saveDraft } from "../../../src/db/database";
import { fillRoute } from "../../../src/features/vistoria/entry";
import { headerError, headerFields } from "../../../src/features/vistoria/header";
import { useAppStore } from "../../../src/store/app";
import type { InspectionDraft } from "../../../src/types";
import { Button, Card, Field, Header, Message, Screen } from "../../../src/ui/components";
import { TEXTOS } from "../../../src/ui/textos";
import { tokens, useColors } from "../../../src/ui/theme";

/** Campos de cabeçalho do formulário (settings.header_fields), antes do primeiro item. */
export default function HeaderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const access = useAppStore((state) => state.access);
  const [draft, setDraft] = useState<InspectionDraft>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  useEffect(() => {
    void getDraft(id).then((saved) => {
      if (!saved) return;
      setDraft(saved);
      setValues(saved.headerValues ?? {});
    });
  }, [id]);

  if (!draft) return <Screen><Header title="Antes de começar" /><Message text={TEXTOS.carregando} /></Screen>;
  const fields = headerFields(draft.schema);

  const next = async () => {
    const message = headerError(draft.schema, values);
    if (message) {
      setError(message);
      return;
    }
    await saveDraft({ ...draft, headerValues: values, updatedAt: new Date().toISOString() });
    router.replace(fillRoute({ ...draft, headerValues: values }, access));
  };

  const set = (code: string, value: string) => {
    setValues({ ...values, [code]: value });
    setError("");
  };

  return (
    <Screen>
      <Header title="Antes de começar" subtitle={draft.templateName} />
      <Card>
        {fields.map((field) => {
          const label = `${field.label} (${field.required !== false ? "obrigatório" : "opcional"})`;
          return field.choice_list ? (
            <View key={field.code} style={{ gap: tokens.spacing[2] }}>
              <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>{label}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.spacing[2] }}>
                {(field.options ?? []).map((option) => (
                  <Button
                    key={option}
                    label={`${values[field.code] === option ? "✓ " : ""}${option}`}
                    testID={`header-${field.code}-${option}`}
                    variant={values[field.code] === option ? "primary" : "secondary"}
                    onPress={() => set(field.code, option)}
                  />
                ))}
              </View>
            </View>
          ) : (
            <Field key={field.code} label={label} testID={`header-${field.code}`} value={values[field.code] ?? ""} onChangeText={(value) => set(field.code, value)} autoCapitalize="sentences" />
          );
        })}
      </Card>
      {error ? <Message text={error} error /> : null}
      <Button label={TEXTOS.continuar} testID="header-continue" onPress={() => void next()} />
    </Screen>
  );
}
