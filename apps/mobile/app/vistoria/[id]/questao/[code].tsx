import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Image, Pressable, Text, View } from "react-native";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { AUTO_ADVANCE_DELAY_MS } from "../../../../src/features/vistoria/choiceUi";
import { stepRoute } from "../../../../src/features/vistoria/entry";
import {
  firstStep, flowCodes, flowEntries, nextStep, previewRows, previousStep, progressPercent, stepAfterPreviewEdit, UNANSWERED_TEXT,
  type FlowStep,
} from "../../../../src/features/vistoria/flow";
import { headerError } from "../../../../src/features/vistoria/header";
import { QuestionView } from "../../../../src/features/vistoria/items/QuestionView";
import type { MediaRoute } from "../../../../src/features/vistoria/items/types";
import { usesOnePerScreen } from "../../../../src/features/access/appAccess";
import { isLegacySchema } from "../../../../src/features/vistoria/itemTypes";
import { isImageType } from "../../../../src/features/vistoria/media";
import { appendMedia, removeMedia } from "../../../../src/features/vistoria/mediaDraft";
import { draftPathAnswers } from "../../../../src/features/vistoria/path";
import { questionError } from "../../../../src/features/vistoria/questionValidation";
import { useAppStore } from "../../../../src/store/app";
import { answerKey, type CapturedPhoto, type DraftAnswer, type InspectionDraft } from "../../../../src/types";
import { DescartarChecklist } from "../../../../src/features/rascunho/DescartarChecklist";
import { questionPosition } from "../../../../src/features/vistoria/progresso";
import { ActionBar, Button, Card, Icon, Message, OfflineBanner, ProgressBar, SavedNote, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
import { tokens, useColors } from "../../../../src/ui/theme";

/** Aviso de validação no topo: some depois de 3 s (plataforma anterior). */
const WARNING_MS = 3000;

/**
 * Preenchimento "uma questão por tela" (SPEC onda 3 B): UMA questão do caminho por tela, `Anterior` /
 * `Confirmar`, barra de progresso com `NN%`, auto-avanço e pré-visualização. A tela final (envio) é `finalizar`.
 */
export default function QuestionScreen() {
  const { id, code, from, aviso } = useLocalSearchParams<{ id: string; code: string; from?: string; aviso?: string }>();
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  const [draft, setDraft] = useState<InspectionDraft>();
  const [warning, setWarning] = useState("");
  // Motivo da última tentativa de avançar: a questão fica marcada até a pessoa mexer na resposta.
  const [marked, setMarked] = useState("");
  const [savedAt, setSavedAt] = useState<Date>();
  const draftRef = useRef<InspectionDraft | undefined>(undefined);
  const warningTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useFocusEffect(useCallback(() => {
    let active = true;
    void getDraft(id).then((saved) => {
      if (!active || !saved) return;
      // Campos de cabeçalho pendentes (ex.: rascunho retomado): preenche antes da primeira questão.
      if (headerError(saved.schema, saved.headerValues)) {
        router.replace({ pathname: "/vistoria/[id]/cabecalho", params: { id: saved.id } });
        return;
      }
      // Chave app.uma_questao_por_tela desligada: o preenchimento segue pelo fluxo por seções (mesmas respostas).
      if (!usesOnePerScreen(saved.schema, access)) {
        router.replace({ pathname: "/vistoria/[id]/secao/[n]", params: { id: saved.id, n: String(saved.sectionIndex ?? 0) } });
        return;
      }
      const next = { ...saved, questionCode: code };
      draftRef.current = next;
      setDraft(next);
      void saveDraft(next);
      // Questão reaberta pela tela final porque estava inválida: mostra o motivo no topo.
      if (aviso) {
        setWarning(aviso);
        warningTimer.current = setTimeout(() => setWarning(""), WARNING_MS);
      }
    });
    return () => {
      active = false;
      clearTimeout(advanceTimer.current);
      clearTimeout(warningTimer.current);
    };
  }, [id, code, aviso, router, access]));

  const pathAnswers = useMemo(() => (draft ? draftPathAnswers(draft.answers) : {}), [draft]);
  const entry = useMemo(() => (draft ? flowEntries(draft.schema, pathAnswers).find((candidate) => candidate.item.code === code) : undefined), [draft, pathAnswers, code]);

  // Questão que saiu do caminho (resposta anterior mudou): recomeça do primeiro item do caminho.
  useEffect(() => {
    if (draft && !entry) router.replace(stepRoute(draft.id, firstStep(draft.schema, pathAnswers)));
  }, [draft, entry, pathAnswers, router]);

  const showWarning = useCallback((message: string) => {
    setWarning(message);
    clearTimeout(warningTimer.current);
    warningTimer.current = setTimeout(() => setWarning(""), WARNING_MS);
  }, []);

  const go = useCallback(async (step: FlowStep, base: InspectionDraft) => {
    clearTimeout(advanceTimer.current);
    const saved: InspectionDraft = { ...base, ...(step.kind === "item" ? { questionCode: step.code } : {}), updatedAt: new Date().toISOString() };
    draftRef.current = saved;
    await saveDraft(saved);
    router.replace(stepRoute(saved.id, step));
  }, [router]);

  /** Tela anterior: a da pré-visualização que abriu a questão (se ainda no caminho) ou a anterior do caminho. */
  const previousOf = useCallback((base: InspectionDraft): FlowStep | undefined => {
    const answers = draftPathAnswers(base.answers);
    if (from && flowCodes(base.schema, answers).includes(from)) return { kind: "item", code: from };
    return previousStep(base.schema, answers, { kind: "item", code });
  }, [from, code]);

  // Botão voltar do aparelho = `Anterior` (na primeira questão sai da tela normalmente).
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      const base = draftRef.current;
      const previous = base ? previousOf(base) : undefined;
      if (!base || !previous) return false;
      void go(previous, base);
      return true;
    });
    return () => subscription.remove();
  }, [go, previousOf]));

  const apply = (next: DraftAnswer): InspectionDraft | undefined => {
    const base = draftRef.current;
    if (!base || !entry) return undefined;
    const updated: InspectionDraft = {
      ...base,
      answers: { ...base.answers, [answerKey(entry.section.code, next.itemCode)]: next },
      status: "in_progress",
      updatedAt: new Date().toISOString(),
    };
    draftRef.current = updated;
    setDraft(updated);
    setMarked("");
    void saveDraft(updated).then(() => setSavedAt(new Date()));
    return updated;
  };

  const persist = (next: InspectionDraft) => {
    next.updatedAt = new Date().toISOString();
    draftRef.current = next;
    setDraft(next);
    setMarked("");
    void saveDraft(next).then(() => setSavedAt(new Date()));
  };

  const confirm = async () => {
    const base = draftRef.current;
    if (!base || !entry) return;
    const { item, section } = entry;
    const message = questionError(item, base.answers[answerKey(section.code, item.code)], base.photos, new Date(), isLegacySchema(base.schema), access);
    if (message) {
      showWarning(message);
      setMarked(message);
      return;
    }
    setWarning("");
    setMarked("");
    const answers = draftPathAnswers(base.answers);
    // Aberta pela pré-visualização: volta a ela se o caminho ainda passa por ela.
    const step = from ? stepAfterPreviewEdit(base.schema, answers, item.code, from) : nextStep(base.schema, answers, item.code);
    await go(step, base);
  };

  const addFile = (file: CapturedPhoto) => {
    const base = draftRef.current;
    if (!base) return;
    // appendMedia confere tipo, tamanho e media_limit e lança Error com a mensagem para o cartão do item.
    persist(appendMedia(base, file));
  };

  const openMedia = (item: string, route: MediaRoute) => {
    if (!draft) return;
    router.push({ pathname: `/vistoria/[id]/${route}/[item]` as "/vistoria/[id]/foto/[item]", params: { id: draft.id, item } });
  };

  if (!draft || !entry) {
    return <Screen><Message text={TEXTOS.carregando} /></Screen>;
  }

  const { item, section } = entry;
  const percent = progressPercent(draft.schema, { kind: "item", code: item.code });
  const previous = previousOf(draft);
  const position = questionPosition(draft, item.code);
  const progressLabel = position && item.type !== "preview" ? `${position.sectionLabel} · ${position.label}` : `${percent}% do checklist`;
  const footer = (
    <ActionBar
      label={TEXTOS.confirmar}
      iconRight="arrow-forward"
      testID="confirm-question"
      onPress={() => void confirm()}
      secondary={previous ? <Button label={TEXTOS.anterior} testID="previous-question" variant="ghost" icon="arrow-back" onPress={() => void go(previous, draft)} /> : undefined}
    />
  );
  const rows = item.type === "preview" ? previewRows(draft.schema, pathAnswers, draft.answers, draft.photos, item.code) : [];

  return (
    <Screen footer={footer}>
      {warning ? (
        <View testID="question-warning">
          <Message text={warning} warn />
        </View>
      ) : null}
      {!online ? <OfflineBanner /> : null}
      <ProgressBar percent={percent} label={progressLabel} showPercent progressTextTestID="question-progress" />
      <SavedNote savedAt={savedAt} />

      {item.type === "preview" ? (
        <Card>
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold }}>{item.label}</Text>
          {item.help_text ? <Text style={{ color: colors.mutedForeground }}>{item.help_text}</Text> : null}
          {rows.map((row) => (
            <Pressable
              key={row.code}
              accessibilityRole="button"
              accessibilityLabel={`${row.number} ${row.title}`}
              testID={`preview-${row.code}`}
              onPress={() => router.replace({ pathname: "/vistoria/[id]/questao/[code]", params: { id: draft.id, code: row.code, from: item.code } })}
              style={{ gap: tokens.spacing[1], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: tokens.spacing[2], minHeight: 48, justifyContent: "center" }}
            >
              <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>{`${row.number} ${row.title}${row.required ? " *" : ""}`}</Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[1] }}>
                <Icon name={row.summary.answered ? "checkmark-circle" : "alert-circle-outline"} size={16} color={row.summary.answered ? colors.mutedForeground : colors.destructive} />
                <Text style={{ flex: 1, color: row.summary.answered ? colors.mutedForeground : colors.destructive }}>{row.summary.answered ? row.summary.text : UNANSWERED_TEXT}</Text>
              </View>
              <View style={{ flexDirection: "row", gap: tokens.spacing[1] }}>
                {draft.photos.filter((photo) => photo.itemCode === row.code && isImageType(photo.contentType)).slice(0, 4).map((photo) => (
                  <Image key={photo.id} source={{ uri: photo.uri }} accessibilityLabel={`Miniatura de ${row.title}`} style={{ width: 40, height: 40, borderRadius: 4, backgroundColor: colors.muted }} />
                ))}
              </View>
            </Pressable>
          ))}
        </Card>
      ) : (
        <QuestionView
          key={item.code}
          item={item}
          sectionCode={section.code}
          answer={draft.answers[answerKey(section.code, item.code)]}
          photos={draft.photos.filter((photo) => photo.itemCode === item.code)}
          onChange={(value) => void apply(value)}
          onAddPhoto={() => openMedia(item.code, "foto")}
          onOpenMedia={(route) => openMedia(item.code, route)}
          onAddFile={addFile}
          onRemoveFile={(fileId) => persist(removeMedia(draft, fileId))}
          question
          error={marked || undefined}
          onAutoAdvance={() => {
            clearTimeout(advanceTimer.current);
            advanceTimer.current = setTimeout(() => void confirm(), AUTO_ADVANCE_DELAY_MS);
          }}
        />
      )}

      <DescartarChecklist
        draftId={draft.id}
        plate={draft.vehicles[0]?.plate}
        answered={Object.keys(draft.answers).length}
        onDiscarded={() => {
          clearTimeout(advanceTimer.current);
          router.replace("/(tabs)/inicio");
        }}
      />
    </Screen>
  );
}
