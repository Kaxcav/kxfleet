import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import SignatureCanvas, { type SignatureViewRef } from "react-native-signature-canvas";
import { v7 as uuidv7 } from "uuid";

import { getDraft, saveDraft } from "../../../../src/db/database";
import { appendMedia } from "../../../../src/features/vistoria/mediaDraft";
import { flattenItems } from "../../../../src/features/vistoria/path";
import { base64ToBytes, sha256Bytes } from "../../../../src/lib/binary";
import type { TemplateItem } from "../../../../src/types";
import { ActionBar, Button, Header, Message, Screen } from "../../../../src/ui/components";
import { TEXTOS } from "../../../../src/ui/textos";
import { tokens, useColors } from "../../../../src/ui/theme";

/** Quadro de assinatura de um item `signature`: o PNG vai em photos com item_code. */
export default function ItemSignatureScreen() {
  const { id, item } = useLocalSearchParams<{ id: string; item: string }>();
  const router = useRouter();
  const colors = useColors();
  const pad = useRef<SignatureViewRef>(null);
  const [def, setDef] = useState<TemplateItem>();
  const [error, setError] = useState("");

  useEffect(() => {
    void getDraft(id).then((draft) => setDef(draft ? flattenItems(draft.schema).find((entry) => entry.item.code === item)?.item : undefined));
  }, [id, item]);

  const [empty, setEmpty] = useState(false);

  const signed = async (value: string) => {
    try {
      const uri = value.startsWith("data:") ? value : `data:image/png;base64,${value}`;
      const bytes = base64ToBytes(uri);
      const draft = await getDraft(id);
      if (!draft) throw new Error(TEXTOS.rascunhoNaoEncontrado);
      await saveDraft(appendMedia(draft, {
        id: uuidv7(),
        itemCode: item,
        uri,
        bytes: bytes.byteLength,
        sha256: await sha256Bytes(bytes),
        contentType: "image/png",
        takenAt: new Date().toISOString(),
      }));
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível guardar a assinatura. Tente assinar de novo.");
    }
  };

  return (
    <Screen
      scroll={false}
      footer={(
        <ActionBar
          label="Confirmar assinatura"
          icon="checkmark"
          testID="confirm-signature"
          onPress={() => { setEmpty(false); pad.current?.readSignature(); }}
          secondary={(
            <>
              {empty ? <Message text="Assine na área acima antes de confirmar." error /> : null}
              {error ? <Message text={error} error /> : null}
              <Button label={TEXTOS.limparAssinaturaQuadro} testID="clear-signature" variant="secondary" icon="refresh" onPress={() => { pad.current?.clearSignature(); setEmpty(false); setError(""); }} />
              <Button label={TEXTOS.cancelar} variant="ghost" icon="close" onPress={() => router.back()} />
            </>
          )}
        />
      )}
    >
      <Header title={def?.label ?? "Assinatura"} subtitle={TEXTOS.assinarComODedo} />
      <View style={{ flex: 1, minHeight: 320, borderColor: colors.input, borderWidth: 1, borderRadius: tokens.light.radius, overflow: "hidden" }}>
        <SignatureCanvas
          ref={pad}
          onOK={(value) => void signed(value)}
          onError={(reason) => setError(reason.message)}
          onEmpty={() => setEmpty(true)}
          descriptionText=""
          clearText={TEXTOS.limparAssinaturaQuadro}
          confirmText="Confirmar"
          webStyle={`.m-signature-pad {box-shadow: none; border: none;} .m-signature-pad--body {border: none;} .m-signature-pad--footer {display: none;} body,html {background-color: ${colors.card}; color: ${colors.foreground};}`}
          backgroundColor={colors.card}
          penColor={colors.foreground}
          dataURL="image/png"
          style={{ flex: 1 }}
        />
      </View>
    </Screen>
  );
}
