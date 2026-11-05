import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useState } from "react";

import { api, apiError, deviceInput } from "../../src/api/client";
import { logout } from "../../src/api/session";
import { useAppStore } from "../../src/store/app";
import { Button, Card, Header, Message, Screen } from "../../src/ui/components";
export default function ProfileScreen() {
  const router = useRouter();
  const session = useAppStore((state) => state.session);
  const online = useAppStore((state) => state.online);
  const queue = useAppStore((state) => state.queue);
  const setAuth = useAppStore((state) => state.setAuth);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const registerPush = async () => {
    setLoading(true);
    setMessage("");
    try {
      const permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) throw new Error("Permita notificações para registrar este aparelho.");
      const token = await Notifications.getExpoPushTokenAsync();
      const { error } = await api.POST("/devices", { body: deviceInput(token.data) });
      if (error) throw apiError(error, "Não foi possível registrar o token de notificações.");
      setMessage("Dispositivo registrado para notificações.");
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : "Registro de notificações indisponível neste ambiente.");
    } finally {
      setLoading(false);
    }
  };

  const signOut = async () => {
    await logout();
    setAuth("login");
    router.replace("/(auth)/login");
  };

  return (
    <Screen>
      <Header title="Perfil" subtitle="Conta, dispositivo e dados locais." />
      <Card>
        <Message text={session?.user.name ?? "Usuário"} />
        <Message text={session?.user.email ?? ""} />
        <Message text={`${queue.checklists} checklists e ${queue.photos} fotos aguardando sincronização.`} />
        <Message text={`Dispositivo: ${session?.deviceId ?? "não registrado"}`} />
      </Card>
      <Card>
        <Button label="Registrar notificações" testID="register-push" onPress={() => void registerPush()} loading={loading} disabled={!online} />
        {message ? <Message text={message} /> : null}
      </Card>
      <Button label="Sair da conta" testID="logout" variant="danger" onPress={() => void signOut()} />
    </Screen>
  );
}
