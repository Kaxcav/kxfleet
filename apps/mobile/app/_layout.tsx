import "../src/lib/crypto-polyfill";
import NetInfo from "@react-native-community/netinfo";
import * as Sentry from "@sentry/react-native";
import { Stack, useRouter } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { restoreSession } from "../src/api/session";
import { initializeDatabase, countPending } from "../src/db/database";
import { getActiveScope } from "../src/db/scope";
import { refreshAccess } from "../src/features/access/refreshAccess";
import { limparMidiaOrfa } from "../src/features/rascunho/limpeza";
import { registerPushNotificationListeners } from "../src/features/notificacoes/push";
import { synchronize } from "../src/sync";
import { useAppStore } from "../src/store/app";
import { useColors } from "../src/ui/theme";

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (sentryDsn) Sentry.init({ dsn: sentryDsn, enableAutoSessionTracking: true });

export default function RootLayout() {
  const colors = useColors();
  const router = useRouter();
  const authStatus = useAppStore((state) => state.authStatus);
  const setAuth = useAppStore((state) => state.setAuth);
  const setOnline = useAppStore((state) => state.setOnline);
  const setQueue = useAppStore((state) => state.setQueue);
  const setSyncing = useAppStore((state) => state.setSyncing);

  useEffect(() => {
    if (authStatus === "login") router.replace("/(auth)/login");
  }, [authStatus, router]);

  // Chaves da Central de controle: relê a projeção guardada da conta ativa ao entrar/trocar de conta (padrão: tudo ligado).
  const sessionUser = useAppStore((state) => state.session?.user.id);
  useEffect(() => {
    void refreshAccess();
  }, [authStatus, sessionUser]);

  useEffect(
    () => registerPushNotificationListeners((route) => router.push(route)),
    [router],
  );

  useEffect(() => {
    let mounted = true;
    const refreshQueue = async () => {
      if (!getActiveScope()) {
        setQueue({ checklists: 0, photos: 0, attention: 0 });
        return;
      }
      setQueue(await countPending());
    };
    const runSync = async (reference = false) => {
      const online = useAppStore.getState().online;
      if (!online || useAppStore.getState().syncing || !getActiveScope()) return;
      setSyncing(true);
      try { await synchronize(online, reference); } catch (error) { void error; /* telas exibem o estado persistido e permitem retry */ }
      if (mounted) {
        setSyncing(false);
        await refreshQueue();
      }
    };
    const boot = async () => {
      initializeDatabase();
      const session = await restoreSession();
      if (mounted) setAuth(session ? "pin" : "login", session);
      await refreshQueue();
      // Limpeza de mídia órfã uma vez por abertura, depois de a fila de envio processar (nunca apaga o que ainda é usado).
      if (session) void runSync(true).then(() => limparMidiaOrfa());
    };
    void boot();
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      setOnline(online);
      if (online) void runSync();
    });
    const appSubscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void runSync(true);
    });
    const interval = setInterval(() => void runSync(), 15_000);
    return () => {
      mounted = false;
      unsubscribe();
      appSubscription.remove();
      clearInterval(interval);
    };
  }, [setAuth, setOnline, setQueue, setSyncing]);

  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="vistoria" />
    </Stack>
  );
}
