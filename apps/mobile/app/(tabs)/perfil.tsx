import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { api, apiError, deviceInput } from "../../src/api/client";
import { logout } from "../../src/api/session";
import { logoutConfirmation } from "../../src/features/conta/sair";
import { iniciais, sincronizacaoLabel, totalEsperando } from "../../src/features/conta/telas";
import { permissionCopy } from "../../src/features/permissoes/mensagens";
import { reopenIntro } from "../../src/features/primeiroUso/comoFunciona";
import { metaStore } from "../../src/features/primeiroUso/store";
import { useAppStore } from "../../src/store/app";
import { BrandMark, Button, Card, Header, ListItem, Message, OfflineBanner, PermissionNotice, Screen, Section, StatusChip, TAB_SCREEN_EDGES } from "../../src/ui/components";
import { TEXTOS } from "../../src/ui/textos";
import { tokens, useColors, useCompanyName } from "../../src/ui/theme";

export default function ProfileScreen() {
  const router = useRouter();
  const colors = useColors();
  const company = useCompanyName();
  const session = useAppStore((state) => state.session);
  const online = useAppStore((state) => state.online);
  const queue = useAppStore((state) => state.queue);
  const setAuth = useAppStore((state) => state.setAuth);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [showSettings, setShowSettings] = useState(false);
  const [problem, setProblem] = useState(false);
  const [support, setSupport] = useState(false);

  const registerPush = async () => {
    setLoading(true);
    setMessage("");
    setShowSettings(false);
    setProblem(false);
    try {
      const permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) {
        const copy = permissionCopy("notificacoes", { granted: false, canAskAgain: permission.canAskAgain });
        setMessage(copy.denied);
        setShowSettings(copy.showSettings);
        setProblem(true);
        return;
      }
      const token = await Notifications.getExpoPushTokenAsync();
      const { error } = await api.POST("/devices", { body: deviceInput(token.data) });
      if (error) throw apiError(error, TEXTOS.avisosFalha);
      setMessage(TEXTOS.avisosPronto);
    } catch {
      setMessage(TEXTOS.avisosFalha);
      setProblem(true);
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    await logout();
    setAuth("login");
    router.replace("/(auth)/login");
  };

  // Sair não apaga checklists nem fila: ficam no aparelho (por usuário e empresa) e saem quando a mesma conta entrar de novo.
  const confirmSignOut = () => {
    const confirmation = logoutConfirmation(queue);
    Alert.alert(confirmation.title, confirmation.message, [
      { text: confirmation.cancelLabel, style: "cancel" },
      { text: confirmation.confirmLabel, style: "destructive", onPress: () => void signOut() },
    ]);
  };

  const showIntroAgain = async () => {
    if (session?.user.id) await reopenIntro(metaStore, session.user.id);
    router.navigate("/(tabs)/inicio");
  };

  const name = session?.user.name ?? "Usuário";
  const waiting = totalEsperando(queue);

  return (
    <Screen edges={TAB_SCREEN_EDGES}>
      <Header title="Conta" subtitle="Seus dados e o que está esperando para enviar." />
      {!online ? <OfflineBanner /> : null}
      <Section title="Você">
        <Card>
          <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[3] }}>
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{ width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", backgroundColor: colors.secondary }}
            >
              <Text style={{ color: colors.secondaryForeground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{iniciais(name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.foreground, fontSize: tokens.typography.size18, fontWeight: tokens.typography.semibold }}>{name}</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>{session?.user.email ?? ""}</Text>
            </View>
          </View>
          {company ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] }}>
              <BrandMark size={24} />
              <Text style={{ color: colors.foreground, fontSize: tokens.typography.size16 }}>{company}</Text>
            </View>
          ) : null}
        </Card>
      </Section>
      <Section title="Envio dos checklists">
        <Card>
          <StatusChip status={waiting > 0 ? (online ? "pending" : "warn") : "ok"} label={waiting > 0 ? "Esperando para enviar" : "Tudo enviado"} />
          <Message text={sincronizacaoLabel(queue, online)} />
        </Card>
      </Section>
      <Section title="Ajuda e avisos">
        <ListItem testID="show-intro" icon="help-circle-outline" title="Ver como funciona" subtitle="Rever o passo a passo do Início." onPress={() => void showIntroAgain()} />
        <Card>
          <Button label="Receber avisos no celular" testID="register-push" icon="notifications-outline" variant="secondary" onPress={() => void registerPush()} loading={loading} disabled={!online} />
          {!online ? <Message text="Para ativar os avisos é preciso estar com internet." /> : null}
          <Message text={TEXTOS.avisosPara} />
          {message ? (problem ? <PermissionNotice text={message} showSettings={showSettings} /> : <Message text={message} />) : null}
        </Card>
        <Card>
          <Button label={support ? "Esconder detalhes para o suporte" : "Detalhes para o suporte"} testID="support-details" variant="ghost" onPress={() => setSupport((current) => !current)} />
          {support ? <Message text={`Código do aparelho: ${session?.deviceId ?? "não registrado"}`} /> : null}
        </Card>
      </Section>
      <Section title="Sessão">
        <Button label="Sair da conta" testID="logout" variant="danger" icon="log-out-outline" onPress={confirmSignOut} />
      </Section>
    </Screen>
  );
}
