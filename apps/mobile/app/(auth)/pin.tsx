import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";

import { hasPin, setPin, verifyPin } from "../../src/api/pin";
import { logout } from "../../src/api/session";
import {
  FORGOT_PIN_ACTION, FORGOT_PIN_OFFLINE, FORGOT_PIN_TEXT, FORGOT_PIN_TITLE, PIN_FORMAT_ERROR, PIN_MISMATCH, PIN_WRONG, pinLockMessage,
} from "../../src/features/conta/pinMensagens";
import { synchronize } from "../../src/sync";
import { useAppStore } from "../../src/store/app";
import { Button, Card, Field, Header, Message, Screen } from "../../src/ui/components";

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
  const [lockedUntil, setLockedUntil] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [forgot, setForgot] = useState(false);

  useFocusEffect(useCallback(() => {
    void hasPin().then((exists) => setCreating(!exists)).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : "Não foi possível abrir o PIN.");
    });
  }, []));

  // Contagem regressiva do bloqueio: atualiza a cada segundo até liberar.
  const remainingMs = Math.max(0, lockedUntil - now);
  useEffect(() => {
    if (lockedUntil <= Date.now()) return undefined;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= lockedUntil) {
        setLockedUntil(0);
        setError("");
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [lockedUntil]);

  const submit = async () => {
    setError("");
    if (!/^\d{4,6}$/.test(pin)) {
      setError(PIN_FORMAT_ERROR);
      return;
    }
    setLoading(true);
    try {
      if (creating) {
        if (pin !== confirmation) throw new Error(PIN_MISMATCH);
        await setPin(pin);
      } else {
        const result = await verifyPin(pin);
        if (!result.ok) {
          if (result.remainingMs) {
            setNow(Date.now());
            setLockedUntil(Date.now() + result.remainingMs);
            throw new Error(pinLockMessage(result.remainingMs));
          }
          throw new Error(PIN_WRONG);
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

  // Esqueci o PIN: sai da sessão (só ela) e entra de novo com e-mail e senha; o login cria um PIN novo.
  // Rascunhos, fotos e fila de envio ficam no aparelho (o banco local é separado por usuário e empresa).
  const reenter = async () => {
    setLoading(true);
    try {
      await logout();
      router.replace("/(auth)/login");
    } finally {
      setLoading(false);
    }
  };

  const locked = remainingMs > 0;
  return (
    <Screen style={{ justifyContent: "center" }}>
      <Header
        title={creating ? "Crie um PIN de 4 a 6 números" : "Digite seu PIN"}
        subtitle={creating ? "Você vai digitar este PIN sempre que abrir o app." : "Seus checklists salvos neste aparelho continuam protegidos."}
      />
      <Field label="PIN" testID="pin-input" value={pin} onChangeText={setPinValue} secureTextEntry keyboardType="number-pad" placeholder="4 a 6 números" />
      {creating ? <Field label="Confirme o PIN" testID="pin-confirmation" value={confirmation} onChangeText={setConfirmation} secureTextEntry keyboardType="number-pad" placeholder="Repita o PIN" /> : null}
      {locked ? <Message text={pinLockMessage(remainingMs)} error /> : error ? <Message text={error} error /> : null}
      <Button label={creating ? "Salvar PIN" : "Desbloquear"} testID="pin-submit" onPress={() => void submit()} loading={loading} disabled={locked} />
      {!creating ? (
        forgot ? (
          <Card>
            <Message text={FORGOT_PIN_TEXT} />
            {!online ? <Message text={FORGOT_PIN_OFFLINE} warn /> : null}
            <Button label={FORGOT_PIN_ACTION} testID="pin-forgot-confirm" onPress={() => void reenter()} loading={loading} disabled={!online} />
            <Button label="Cancelar" variant="ghost" onPress={() => setForgot(false)} />
          </Card>
        ) : (
          <Button label={FORGOT_PIN_TITLE} testID="pin-forgot" variant="ghost" onPress={() => setForgot(true)} />
        )
      ) : null}
    </Screen>
  );
}
