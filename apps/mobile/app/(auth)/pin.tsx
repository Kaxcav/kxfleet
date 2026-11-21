import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";

import { hasPin, setPin, verifyPin } from "../../src/api/pin";
import { logout } from "../../src/api/session";
import { PinCampo } from "../../src/features/conta/PinCampo";
import {
  FORGOT_PIN_ACTION, FORGOT_PIN_OFFLINE, FORGOT_PIN_TEXT, FORGOT_PIN_TITLE, PIN_FORMAT_ERROR, PIN_MISMATCH, PIN_WRONG, pinLockMessage,
} from "../../src/features/conta/pinMensagens";
import { countdownLabel, pinGuide } from "../../src/features/conta/telas";
import { synchronize } from "../../src/sync";
import { useAppStore } from "../../src/store/app";
import { ActionBar, BrandMark, Button, Card, Icon, Message, Screen } from "../../src/ui/components";
import { tokens, useColors } from "../../src/ui/theme";

export default function PinScreen() {
  const router = useRouter();
  const colors = useColors();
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
          setPinValue("");
          throw new Error(PIN_WRONG);
        }
      }
      setAuth("ready", session);
      router.replace("/(tabs)/inicio");
      if (online) void synchronize(true, "delta").catch(() => undefined);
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
  const guide = pinGuide(creating, pin, confirmation);
  const mismatch = creating && confirmation.length > 0 && !pin.startsWith(confirmation);
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Screen
        style={{ justifyContent: "center" }}
        footer={(
          <ActionBar
            label={creating ? "Salvar PIN" : "Desbloquear"}
            testID="pin-submit"
            icon={creating ? "checkmark" : "lock-open-outline"}
            onPress={() => void submit()}
            loading={loading}
            disabled={locked || !guide.ready}
            secondary={(
              <>
                {locked ? <Message text={pinLockMessage(remainingMs)} error /> : error ? <Message text={error} error /> : null}
                {!locked && !error && guide.missing ? <Message text={guide.missing} /> : null}
              </>
            )}
          />
        )}
      >
        <View style={{ alignItems: "center", gap: tokens.spacing[2] }}>
          <BrandMark size={56} />
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold, textAlign: "center" }}>{guide.title}</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14, textAlign: "center" }}>{guide.subtitle}</Text>
        </View>
        {locked ? (
          <Card style={{ alignItems: "center" }}>
            <Icon name="lock-closed-outline" size={28} color={colors.destructive} />
            <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, fontSize: tokens.typography.size32, fontWeight: tokens.typography.semibold, fontVariant: ["tabular-nums"] }}>{countdownLabel(remainingMs)}</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14, textAlign: "center" }}>Muitas tentativas. Você poderá tentar de novo quando a contagem acabar.</Text>
          </Card>
        ) : null}
        <PinCampo
          label={creating ? "1. Crie o PIN" : "PIN"}
          testID="pin-input"
          value={pin}
          onChange={setPinValue}
          disabled={locked}
          autoFocus
          error={Boolean(error) && !creating}
          note={creating ? "De 4 a 6 números." : undefined}
        />
        {creating ? (
          <PinCampo
            label="2. Repita o PIN"
            testID="pin-confirmation"
            value={confirmation}
            onChange={setConfirmation}
            error={mismatch}
            note={mismatch ? PIN_MISMATCH : undefined}
          />
        ) : null}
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
    </KeyboardAvoidingView>
  );
}
