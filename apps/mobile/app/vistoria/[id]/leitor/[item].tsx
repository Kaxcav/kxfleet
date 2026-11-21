import { CameraView, useCameraPermissions, type BarcodeType } from "expo-camera";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { baseAnswer } from "../../../../src/features/vistoria/items/types";
import { flattenItems } from "../../../../src/features/vistoria/path";
import { useAppStore } from "../../../../src/store/app";
import { answerKey } from "../../../../src/types";
import { permissionCopy } from "../../../../src/features/permissoes/mensagens";
import { ActionBar, Button, Header, Message, PermissionNotice, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
import { tokens } from "../../../../src/ui/theme";

const BARCODES: BarcodeType[] = ["qr", "ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "code93", "itf14", "codabar", "pdf417", "datamatrix", "aztec"];

/** "Ler etiqueta": leitor de código de barras/QR; o valor lido vai para o texto do item (editável depois). */
export default function CodeReaderScreen() {
  const { id, item } = useLocalSearchParams<{ id: string; item: string }>();
  const router = useRouter();
  const access = useAppStore((state) => state.access);
  const [permission, requestPermission] = useCameraPermissions();
  const [error, setError] = useState("");
  const handled = useRef(false);
  const codeCopy = permissionCopy("camera_codigo", permission ? { granted: permission.granted, canAskAgain: permission.canAskAgain } : undefined);

  const onScanned = async ({ data }: { data: string }) => {
    const value = data.trim();
    if (handled.current || !value) return;
    handled.current = true;
    try {
      const draft = await getDraft(id);
      const entry = draft ? flattenItems(draft.schema).find((candidate) => candidate.item.code === item) : undefined;
      if (!draft || !entry) throw new Error("O item não foi encontrado no rascunho.");
      const answer = baseAnswer(entry.section.code, entry.item, { valueText: value });
      await saveDraft({ ...draft, answers: { ...draft.answers, [answerKey(entry.section.code, entry.item.code)]: answer }, updatedAt: new Date().toISOString() });
      router.back();
    } catch (reason) {
      handled.current = false;
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar o código lido. Tente ler de novo ou digite o código.");
    }
  };

  // Chave app.leitura_codigo desligada: rota aberta direto não lê; o código se digita no item.
  if (!access.leituraCodigo) {
    return (
      <Screen>
        <Header title="Ler etiqueta" />
        <Message text="A leitura por câmera foi desligada pela sua empresa. Digite o código no item." />
        <Button label={TEXTOS.voltar} variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen
      scroll={false}
      footer={(
        <ActionBar secondary={error ? <Message text={error} error /> : <Message text="Para digitar o código, volte e escreva no campo do item." />}>
          <Button label="Digitar o código" variant="secondary" large icon="create-outline" onPress={() => router.back()} />
        </ActionBar>
      )}
    >
      <Header title="Ler etiqueta" subtitle="Aponte para o código de barras ou QR. Você também pode digitar o código no item." />
      {permission?.granted ? (
        <CameraView
          accessibilityLabel="Câmera para ler o código"
          testID="code-camera"
          style={{ flex: 1, minHeight: 320, borderRadius: tokens.light.radius }}
          barcodeScannerSettings={{ barcodeTypes: BARCODES }}
          onBarcodeScanned={(event) => void onScanned(event)}
        />
      ) : (
        <>
          <PermissionNotice text={permission && !permission.canAskAgain ? codeCopy.denied : codeCopy.why} showSettings={codeCopy.showSettings} />
          <Button label="Permitir câmera" testID="code-camera-permission" icon="camera-outline" onPress={() => void requestPermission()} />
        </>
      )}
    </Screen>
  );
}
