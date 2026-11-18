import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import { api, apiError, deviceInput } from "../../src/api/client";
import { logout } from "../../src/api/session";
import { logoutConfirmation } from "../../src/features/conta/sair";
import { permissionCopy } from "../../src/features/permissoes/mensagens";
import { reopenIntro } from "../../src/features/primeiroUso/comoFunciona";
import { metaStore } from "../../src/features/primeiroUso/store";
import { useAppStore } from "../../src/store/app";
import { Button, Card, Header, Message, PermissionNotice, Screen } from "../../src/ui/components";
import { contarChecklists, contarFotos, TEXTOS } from "../../src/ui/textos";

export default function ProfileScreen() {
  const router = useRouter();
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

  const waiting = queue.checklists === 0 && queue.photos === 0
    ? "Nada esperando para enviar."
    : `${[queue.checklists > 0 ? contarChecklists(queue.checklists) : "", queue.photos > 0 ? contarFotos(queue.photos) : ""].filter(Boolean).join(" e ")} esperando para enviar.`;

  return (
    <Screen>
      <Header title="Conta" subtitle="Seus dados e o que está esperando para enviar." />
      <Card>
        <Message text={session?.user.name ?? "Usuário"} />
        <Message text={session?.user.email ?? ""} />
        <Message text={waiting} />
        <Button label={support ? "Esconder detalhes para o suporte" : "Detalhes para o suporte"} testID="support-details" variant="ghost" onPress={() => setSupport((current) => !current)} />
        {support ? <Message text={`Código do aparelho: ${session?.deviceId ?? "não registrado"}`} /> : null}
      </Card>
      <Card>
        <Button label="Ver como funciona" testID="show-intro" variant="secondary" onPress={() => void showIntroAgain()} />
      </Card>
      <Card>
        <Button label="Receber avisos no celular" testID="register-push" onPress={() => void registerPush()} loading={loading} disabled={!online} />
        {!online ? <Message text="Para ativar os avisos é preciso estar com internet." /> : null}
        <Message text={TEXTOS.avisosPara} />
        {message ? (problem ? <PermissionNotice text={message} showSettings={showSettings} /> : <Message text={message} />) : null}
      </Card>
      <Button label="Sair da conta" testID="logout" variant="danger" onPress={confirmSignOut} />
    </Screen>
  );
}
