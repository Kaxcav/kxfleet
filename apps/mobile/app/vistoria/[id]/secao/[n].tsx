import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Text, View } from "react-native";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { parseDecimalInput, validContractNumber } from "../../../../src/features/vistoria/number";
import { answerKey, type Answer, type DraftAnswer, type InspectionDraft, type TemplateItem } from "../../../../src/types";
import { Button, Card, Field, Header, Message, OfflineBanner, Screen } from "../../../../src/ui/components";
import { tokens, useColors } from "../../../../src/ui/theme";
import { useAppStore } from "../../../../src/store/app";

export default function SectionScreen() {
  const { id, n } = useLocalSearchParams<{ id: string; n: string }>();
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const [draft, setDraft] = useState<InspectionDraft>();
  const [error, setError] = useState("");
  const sectionNumber = Math.max(0, Number(n) || 0);
  const section = draft?.schema.sections[sectionNumber];

  useFocusEffect(useCallback(() => {
    void getDraft(id).then((saved) => {
      if (!saved) return;
      const next = { ...saved, sectionIndex: sectionNumber };
      setDraft(next);
      void saveDraft(next);
    });
  }, [id, sectionNumber]));

  const persist = async (next: InspectionDraft) => {
    next.updatedAt = new Date().toISOString();
    setDraft(next);
    await saveDraft(next);
  };

  const respond = async (item: TemplateItem, answer: Answer) => {
    if (!draft || !section) return;
    const key = answerKey(section.code, item.code);
    const previous = draft.answers[key];
    const nextAnswer: DraftAnswer = {
      sectionCode: section.code,
      itemCode: item.code,
      answer,
      valueNumber: item.type === "number" ? previous?.valueNumber ?? null : null,
      valueText: answer === "nok" ? previous?.valueText ?? "" : item.type === "text" ? previous?.valueText ?? "" : null,
      ...(item.type === "number" ? { numberInput: previous?.numberInput ?? "", numberInvalid: previous?.numberInvalid ?? false } : {}),
    };
    await persist({ ...draft, answers: { ...draft.answers, [key]: nextAnswer }, status: "in_progress" });
  };

  const changeValue = async (item: TemplateItem, value: string) => {
    if (!draft || !section) return;
    const key = answerKey(section.code, item.code);
    const previous = draft.answers[key];
    if (!previous) return;
    const parsed = item.type === "number" ? parseDecimalInput(value) : undefined;
    await persist({
      ...draft,
      answers: {
        ...draft.answers,
        [key]: {
          ...previous,
          valueNumber: parsed?.value ?? null,
          valueText: item.type === "text" || previous.answer === "nok" ? value : null,
          ...(parsed ? { numberInput: value, numberInvalid: !parsed.valid } : {}),
        },
      },
    });
  };

  const next = () => {
    if (!draft || !section) return;
    for (const item of section.items) {
      if (item.type === "photo" || item.type === "signature") continue;
      const answer = draft.answers[answerKey(section.code, item.code)];
      if (item.required !== false && !answer) {
        setError(`Responda “${item.label}” antes de continuar.`);
        return;
      }
      if (answer && item.type === "number" && !validContractNumber(answer.valueNumber, answer.numberInvalid)) {
        setError(`Informe um número finito válido em “${item.label}”. Use vírgula ou ponto para decimais.`);
        return;
      }
      if (answer && item.type === "text" && item.required !== false && !answer.valueText?.trim()) {
        setError(`Informe o texto em “${item.label}”.`);
        return;
      }
      if (answer?.answer === "nok" && !answer.valueText?.trim()) {
        setError(`Descreva a não conformidade em “${item.label}” antes de continuar.`);
        return;
      }
      if (answer?.answer === "nok" && item.photo_required_on_nok && !draft.photos.some((photo) => photo.itemCode === item.code)) {
        setError(`Tire uma foto de “${item.label}” antes de continuar.`);
        return;
      }
    }
    setError("");
    const destination = sectionNumber + 1 < draft.schema.sections.length
      ? { pathname: "/vistoria/[id]/secao/[n]" as const, params: { id: draft.id, n: String(sectionNumber + 1) } }
      : { pathname: "/vistoria/[id]/finalizar" as const, params: { id: draft.id } };
    router.push(destination);
  };

  if (!draft || !section) {
    return <Screen><Header title="Carregando seção" /><Message text="O rascunho salvo está sendo aberto." /></Screen>;
  }

  const progress = Math.round(((sectionNumber + 1) / draft.schema.sections.length) * 100);
  return (
    <Screen>
      <Header title={section.label} subtitle={`Seção ${sectionNumber + 1} de ${draft.schema.sections.length} · ${progress}%`} />
      <View accessibilityLabel={`Progresso: ${progress}%`} style={{ height: 8, backgroundColor: colors.muted, borderRadius: tokens.light.radius }}>
        <View style={{ height: 8, width: `${progress}%`, backgroundColor: colors.primary, borderRadius: tokens.light.radius }} />
      </View>
      {!online ? <OfflineBanner /> : null}
      {section.items.map((item) => {
        const answer = draft.answers[answerKey(section.code, item.code)];
        const photos = draft.photos.filter((photo) => photo.itemCode === item.code);
        return (
          <Card key={item.code}>
            <Text style={{ color: colors.foreground, fontSize: tokens.typography.size16, fontWeight: tokens.typography.semibold }}>{item.label}</Text>
            {item.type === "photo" || item.type === "signature" ? (
              <Message text="Este item é registrado na etapa de evidências da vistoria." />
            ) : (
              <>
                {item.type !== "number" && item.type !== "text" ? (
                  <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
                    {(["ok", "nok", ...(item.type === "ok_nok_na" ? ["na" as const] : [])] as Answer[]).map((option) => {
                      const label = option === "ok" ? "OK" : option === "nok" ? "NOK" : "N.A.";
                      const selected = answer?.answer === option;
                      return (
                        <Button
                          key={option}
                          label={`${label}${selected ? " ✓" : ""}`}
                          testID={`answer-${section.code}-${item.code}-${option}`}
                          variant={selected ? "primary" : "secondary"}
                          style={{ flex: 1, paddingHorizontal: tokens.spacing[2] }}
                          onPress={() => void respond(item, option)}
                        />
                      );
                    })}
                  </View>
                ) : null}
                {item.type === "number" || item.type === "text" ? (
                  <>
                    {!answer ? <Button label="Preencher item" variant="secondary" onPress={() => void respond(item, "ok")} /> : null}
                    <Field
                      label={item.type === "number" ? "Valor numérico" : "Texto"}
                      testID={`value-${section.code}-${item.code}`}
                      value={item.type === "number" ? answer?.numberInput ?? answer?.valueNumber?.toString() ?? "" : answer?.valueText ?? ""}
                      onChangeText={(value) => void changeValue(item, value)}
                      keyboardType={item.type === "number" ? "decimal-pad" : "default"}
                      multiline={item.type === "text"}
                    />
                  </>
                ) : null}
                {answer?.answer === "nok" ? (
                  <>
                    <Field
                      label="Observação da não conformidade"
                      testID={`note-${section.code}-${item.code}`}
                      value={answer.valueText ?? ""}
                      onChangeText={(value) => void changeValue(item, value)}
                      placeholder="Descreva o que foi encontrado"
                      multiline
                    />
                    <Button
                      label={photos.length ? `Adicionar outra foto (${photos.length})` : item.photo_required_on_nok ? "Tirar foto obrigatória" : "Adicionar foto"}
                      testID={`photo-${section.code}-${item.code}`}
                      variant="secondary"
                      onPress={() => router.push({ pathname: "/vistoria/[id]/foto/[item]", params: { id: draft.id, item: item.code } })}
                    />
                  </>
                ) : null}
              </>
            )}
          </Card>
        );
      })}
      {error ? <Message text={error} error /> : null}
      <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
        <Button label="Voltar" variant="secondary" style={{ flex: 1 }} onPress={() => router.back()} />
        <Button label={sectionNumber + 1 === draft.schema.sections.length ? "Finalizar" : "Próxima seção"} testID="next-section" style={{ flex: 2 }} onPress={next} />
      </View>
    </Screen>
  );
}
