import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { headerError } from "../../../../src/features/vistoria/header";
import { ItemView } from "../../../../src/features/vistoria/items/ItemView";
import type { MediaRoute } from "../../../../src/features/vistoria/items/types";
import { appendMedia, removeMedia } from "../../../../src/features/vistoria/mediaDraft";
import { nextReachableSection } from "../../../../src/features/vistoria/path";
import { draftReachable } from "../../../../src/features/vistoria/validation";
import { pendenciasTexto, sectionPendencies, sectionPosition } from "../../../../src/features/vistoria/progresso";
import { usesOnePerScreen } from "../../../../src/features/access/appAccess";
import { fillRoute } from "../../../../src/features/vistoria/entry";
import { answerKey, type CapturedPhoto, type DraftAnswer, type InspectionDraft } from "../../../../src/types";
import { DescartarChecklist } from "../../../../src/features/rascunho/DescartarChecklist";
import { ActionBar, Button, Header, Message, OfflineBanner, ProgressBar, SavedNote, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
import { useAppStore } from "../../../../src/store/app";

export default function SectionScreen() {
  const { id, n } = useLocalSearchParams<{ id: string; n: string }>();
  const router = useRouter();
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  const [draft, setDraft] = useState<InspectionDraft>();
  // A pessoa tentou avançar: as pendências da seção ficam marcadas e somem conforme ela responde.
  const [attempted, setAttempted] = useState(false);
  const [savedAt, setSavedAt] = useState<Date>();
  const sectionNumber = Math.max(0, Number(n) || 0);
  const section = draft?.schema.sections[sectionNumber];

  useFocusEffect(useCallback(() => {
    void getDraft(id).then((saved) => {
      if (!saved) return;
      // Campos de cabeçalho pendentes (ex.: rascunho retomado): preenche antes dos itens.
      if (headerError(saved.schema, saved.headerValues)) {
        router.replace({ pathname: "/vistoria/[id]/cabecalho", params: { id: saved.id } });
        return;
      }
      // Formulário "uma questão por tela": a tela por seção não se aplica (rota antiga/retomada).
      if (usesOnePerScreen(saved.schema, access)) {
        router.replace(fillRoute(saved, access));
        return;
      }
      const next = { ...saved, sectionIndex: sectionNumber };
      setDraft(next);
      void saveDraft(next);
    });
  }, [id, sectionNumber, router, access]));

  const persist = async (next: InspectionDraft) => {
    next.updatedAt = new Date().toISOString();
    setDraft(next);
    await saveDraft(next);
    setSavedAt(new Date());
  };

  // Recalcula o caminho a cada resposta; as respostas de itens que saíram dele ficam no rascunho
  // (o usuário pode voltar atrás) e só são podadas em draftToPayload.
  const reachable = useMemo(() => (draft ? draftReachable(draft) : new Set<string>()), [draft]);

  const change = async (next: DraftAnswer) => {
    if (!draft || !section) return;
    await persist({ ...draft, answers: { ...draft.answers, [answerKey(section.code, next.itemCode)]: next }, status: "in_progress" });
  };

  const addFile = (file: CapturedPhoto) => {
    if (!draft) return;
    // appendMedia confere tipo, tamanho e media_limit e lança Error com a mensagem para o cartão do item.
    void persist(appendMedia(draft, file));
  };

  const openMedia = (item: string, route: MediaRoute) => {
    if (!draft) return;
    router.push({ pathname: `/vistoria/[id]/${route}/[item]` as "/vistoria/[id]/foto/[item]", params: { id: draft.id, item } });
  };

  const pending = useMemo(
    () => (draft && section && attempted ? sectionPendencies(draft, section, reachable, new Date(), access) : {}),
    [draft, section, reachable, attempted, access],
  );
  const pendingCount = Object.keys(pending).length;

  const next = () => {
    if (!draft || !section) return;
    if (Object.keys(sectionPendencies(draft, section, reachable, new Date(), access)).length > 0) {
      setAttempted(true);
      return;
    }
    setAttempted(false);
    const target = nextReachableSection(draft.schema, reachable, sectionNumber);
    const destination = target >= 0
      ? { pathname: "/vistoria/[id]/secao/[n]" as const, params: { id: draft.id, n: String(target) } }
      : { pathname: "/vistoria/[id]/finalizar" as const, params: { id: draft.id } };
    router.push(destination);
  };

  if (!draft || !section) {
    return <Screen><Header title="Abrindo…" /><Message text={TEXTOS.carregando} /></Screen>;
  }

  const position = sectionPosition(sectionNumber, draft.schema.sections.length);
  const last = nextReachableSection(draft.schema, reachable, sectionNumber) < 0;
  const footer = (
    <ActionBar
      label={last ? "Finalizar" : "Próxima seção"}
      iconRight={last ? "checkmark" : "arrow-forward"}
      testID="next-section"
      onPress={next}
      secondary={(
        <>
          {pendingCount > 0 ? <Message text={pendenciasTexto(pendingCount)} error /> : null}
          <Button label={TEXTOS.voltar} variant="ghost" icon="arrow-back" onPress={() => router.back()} />
        </>
      )}
    />
  );
  return (
    <Screen footer={footer}>
      <Header title={section.label} />
      <ProgressBar current={position.current} total={position.total} testID="section-progress" />
      <SavedNote savedAt={savedAt} />
      {!online ? <OfflineBanner /> : null}
      {section.items.filter((item) => reachable.has(item.code)).map((item) => (
        <ItemView
          key={item.code}
          item={item}
          sectionCode={section.code}
          answer={draft.answers[answerKey(section.code, item.code)]}
          photos={draft.photos.filter((photo) => photo.itemCode === item.code)}
          error={pending[item.code]}
          onChange={(value) => void change(value)}
          onAddPhoto={() => openMedia(item.code, "foto")}
          onOpenMedia={(route) => openMedia(item.code, route)}
          onAddFile={addFile}
          onRemoveFile={(fileId) => void persist(removeMedia(draft, fileId))}
        />
      ))}
      {section.items.every((item) => !reachable.has(item.code)) ? <Message text="Nada a responder nesta seção. Toque em Próxima seção." /> : null}
      <DescartarChecklist
        draftId={draft.id}
        plate={draft.vehicles[0]?.plate}
        answered={Object.keys(draft.answers).length}
        onDiscarded={() => router.replace("/(tabs)/inicio")}
      />
    </Screen>
  );
}
