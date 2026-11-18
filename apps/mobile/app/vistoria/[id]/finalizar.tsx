import * as Location from "expo-location";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import SignatureCanvas, { type SignatureViewRef } from "react-native-signature-canvas";
import { v7 as uuidv7 } from "uuid";

import { enqueueInspection, getDraft, saveDraft } from "../../../src/db/database";
import { base64ToBytes, sha256Bytes } from "../../../src/lib/binary";
import { inspectionProgress, inspectionSummary, validateInspection } from "../../../src/features/vistoria/validation";
import { useAppStore } from "../../../src/store/app";
import { withPayloadHash } from "../../../src/sync/hash";
import { type InspectionDraft, type OutboxEntry } from "../../../src/types";
import { draftToPayload } from "../../../src/features/vistoria/payload";
import { Button, Card, Header, Message, OfflineBanner, Screen } from "../../../src/ui/components";
import { tokens, useColors } from "../../../src/ui/theme";

export default function FinishScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const signatureRef = useRef<SignatureViewRef>(null);
  const [draft, setDraft] = useState<InspectionDraft>();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useFocusEffect(useCallback(() => {
    void getDraft(id).then(setDraft);
  }, [id]));

  const signed = async (value: string) => {
    if (!draft) return;
    try {
      const uri = value.startsWith("data:") ? value : `data:image/png;base64,${value}`;
      const bytes = base64ToBytes(uri);
      if (bytes.byteLength > 2 * 1024 * 1024) throw new Error("A assinatura excedeu 2 MiB.");
      const next: InspectionDraft = {
        ...draft,
        signature: {
          id: cryptoRandomId(),
          uri,
          bytes: bytes.byteLength,
          sha256: await sha256Bytes(bytes),
          contentType: "image/png",
        },
        updatedAt: new Date().toISOString(),
      };
      setDraft(next);
      await saveDraft(next);
      setError("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível salvar a assinatura.");
    }
  };

  const send = async () => {
    if (!draft) return;
    setSending(true);
    setError("");
    try {
      const validation = validateInspection(draft);
      if (validation) throw new Error(validation);
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) throw new Error("Permita o acesso à localização para registrar o fim da vistoria.");
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const completedAt = new Date().toISOString();
      const completed: InspectionDraft = {
        ...draft,
        completedAt,
        geoEnd: { lat: position.coords.latitude, lng: position.coords.longitude },
        status: "completed",
        updatedAt: completedAt,
      };
      const payload = await withPayloadHash(draftToPayload(completed));
      const entry: OutboxEntry = {
        clientId: completed.id,
        clientBatchId: "",
        payload,
        status: "queued",
        attempts: 0,
        nextAttemptAt: 0,
        createdAt: completedAt,
        updatedAt: completedAt,
      };
      await enqueueInspection(completed, entry);
      router.replace({ pathname: "/vistoria/[id]/enviado", params: { id: completed.id } });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível enfileirar a vistoria.");
    } finally {
      setSending(false);
    }
  };

  if (!draft) return <Screen><Header title="Finalizar vistoria" /><Message text="Abrindo o resumo salvo…" /></Screen>;
  const progress = inspectionProgress(draft);
  const summary = inspectionSummary(draft);
  return (
    <Screen>
      <Header title="Finalizar vistoria" subtitle={`${draft.vehicles.map((vehicle) => vehicle.plate).join(" + ")} · ${progress.answered}/${progress.total} itens`} />
      {!online ? <OfflineBanner /> : null}
      <Card>
        <Text style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>Resumo</Text>
        <Text style={{ color: colors.mutedForeground }}>{summary.photos} fotos · {summary.nonConformities} não conformidades</Text>
        <Text style={{ color: colors.mutedForeground }}>Início: {new Date(draft.startedAt).toLocaleString("pt-BR")}</Text>
      </Card>
      <Card>
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontWeight: tokens.typography.semibold }}>Assinatura do motorista</Text>
        <View style={{ height: 220, borderColor: colors.input, borderWidth: 1, borderRadius: tokens.light.radius, overflow: "hidden" }}>
          <SignatureCanvas
            ref={signatureRef}
            onOK={(value) => void signed(value)}
            onError={(reason) => setError(reason.message)}
            descriptionText="Assine com o dedo"
            clearText="Limpar"
            confirmText="Confirmar"
            webStyle={`.m-signature-pad {box-shadow: none; border: none;} .m-signature-pad--body {border: none;} body,html {background-color: ${colors.card}; color: ${colors.foreground};}`}
            backgroundColor={colors.card}
            penColor={colors.foreground}
            dataURL="image/png"
            style={{ flex: 1 }}
          />
        </View>
        {draft.signature ? <Message text="Assinatura registrada e protegida por hash." /> : null}
        <Button
          label="Limpar assinatura"
          variant="secondary"
          onPress={() => {
            signatureRef.current?.clearSignature();
            if (draft) {
              const next = { ...draft, signature: undefined, updatedAt: new Date().toISOString() };
              setDraft(next);
              void saveDraft(next);
            }
          }}
        />
      </Card>
      {error ? <Message text={error} error /> : null}
      <Button label={online ? "Enviar vistoria" : "Salvar na fila"} testID="submit-inspection" onPress={() => void send()} loading={sending} disabled={!draft.signature} />
      <Button label="Voltar às seções" variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}

function cryptoRandomId(): string {
  return uuidv7();
}
