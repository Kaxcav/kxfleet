import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";

import { hasPin, setPin, verifyPin } from "../../src/api/pin";
import { synchronize } from "../../src/sync";
import { useAppStore } from "../../src/store/app";
import { Button, Field, Header, Message, Screen } from "../../src/ui/components";

export default function PinScreen() {
  const router = useRouter();
  const setAuth = useAppStore((state) => state.setAuth);
  const online = useAppStore((state) => state.online);
  const session = useAppStore((state) => state.session);
  const [creating, setCreating] = useState(false);
  const [pin, setPinValue] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useFocusEffect(useCallback(() => {
    void hasPin().then((exists) => setCreating(!exists)).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir o PIN.");
    });
  }, []));

  const submit = async () => {
    setError("");
    if (!/^\d{4,6}$/.test(pin)) {
      setError("O PIN deve ter de 4 a 6 dígitos.");
      return;
    }
    setLoading(true);
    try {
      if (creating) {
        if (pin !== confirmation) throw new Error("A confirmação do PIN não confere.");
        await setPin(pin);
      } else {
        const result = await verifyPin(pin);
        if (!result.ok) {
          if (result.remainingMs) {
            const seconds = Math.max(1, Math.ceil(result.remainingMs / 1000));
            throw new Error(`Muitas tentativas. Aguarde ${seconds} s para tentar novamente.`);
          }
          throw new Error("PIN incorreto. Tente novamente.");
        }
      }
      setAuth("ready", session);
      router.replace("/(tabs)/inicio");
      if (online) void synchronize(true, true).catch(() => undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível validar o PIN.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen style={{ justifyContent: "center" }}>
      <Header
        title={creating ? "Crie seu PIN" : "Digite seu PIN"}
        subtitle={creating ? "Ele protege a reabertura do app neste aparelho." : "Suas vistorias offline continuam protegidas."}
      />
      <Field label="PIN" testID="pin-input" value={pin} onChangeText={setPinValue} secureTextEntry keyboardType="number-pad" placeholder="4 a 6 dígitos" />
      {creating ? <Field label="Confirme o PIN" testID="pin-confirmation" value={confirmation} onChangeText={setConfirmation} secureTextEntry keyboardType="number-pad" placeholder="Repita o PIN" /> : null}
      {error ? <Message text={error} error /> : null}
      <Button label={creating ? "Salvar PIN" : "Desbloquear"} testID="pin-submit" onPress={() => void submit()} loading={loading} />
    </Screen>
  );
}
