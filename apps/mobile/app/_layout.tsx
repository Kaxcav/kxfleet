import "../src/lib/crypto-polyfill";
import NetInfo from "@react-native-community/netinfo";
import * as Sentry from "@sentry/react-native";
import { Stack, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { AppState } from "react-native";

import { restoreSession } from "../src/api/session";
import { initializeDatabase, countPending, onQueueChange } from "../src/db/database";
import { getActiveScope } from "../src/db/scope";
import { refreshAccess } from "../src/features/access/refreshAccess";
import { limparMidiaOrfa } from "../src/features/rascunho/limpeza";
import { registerPushNotificationListeners } from "../src/features/notificacoes/push";
import { createSyncScheduler } from "../src/sync/scheduler";
import { synchronize } from "../src/sync";
import { canSyncNow, pendingWork } from "../src/sync/syncPolicy";
import { useAppStore } from "../src/store/app";
import { useColors, useThemeMode } from "../src/ui/theme";

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (sentryDsn) Sentry.init({ dsn: sentryDsn, enableAutoSessionTracking: true });

export default function RootLayout() {
  const colors = useColors();
  const themeMode = useThemeMode();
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
    let active = AppState.currentState === "active";
    // Conta a fila e atualiza o contador da tela; devolve quantos itens ainda esperam para sair.
    const refreshQueue = async (): Promise<number> => {
      if (!getActiveScope()) {
        setQueue({ checklists: 0, photos: 0, attention: 0 });
        return 0;
      }
      const queue = await countPending();
      setQueue(queue);
      return pendingWork(queue);
    };
    // Sem intervalo fixo: o agendador só tenta quando há fila, quando a internet/tela volta ou entra checklist novo,
    // com espera crescente depois de falha (15 s até 5 min) e parado com o aplicativo em segundo plano.
    const scheduler = createSyncScheduler({
      canRun: () => canSyncNow({ online: useAppStore.getState().online, active, hasScope: getActiveScope() !== undefined }),
      isBusy: () => useAppStore.getState().syncing,
      run: async (reference) => {
        setSyncing(true);
        try {
          await synchronize(true, reference);
        } finally {
          // telas exibem o estado persistido e permitem retry
          if (mounted) setSyncing(false);
        }
      },
      pending: refreshQueue,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    });
    const boot = async () => {
      initializeDatabase();
      const session = await restoreSession();
      if (mounted) setAuth(session ? "pin" : "login", session);
      await refreshQueue();
      // Limpeza de mídia órfã uma vez por abertura, depois de a fila de envio processar (nunca apaga o que ainda é usado).
      // Referência: completa só no primeiro uso da conta; depois, só o que mudou desde o cursor.
      if (session) void scheduler.kick({ reference: "delta", resetBackoff: true }).then(() => limparMidiaOrfa());
    };
    void boot();
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      const wasOnline = useAppStore.getState().online;
      setOnline(online);
      if (online && !wasOnline) void scheduler.kick({ resetBackoff: true });
    });
    const appSubscription = AppState.addEventListener("change", (state) => {
      active = state === "active";
      if (active) void scheduler.kick({ reference: "delta", resetBackoff: true });
      else scheduler.pause();
    });
    const unsubscribeQueue = onQueueChange(() => void scheduler.kick({ resetBackoff: true }));
    return () => {
      mounted = false;
      unsubscribe();
      appSubscription.remove();
      unsubscribeQueue();
      scheduler.stop();
    };
  }, [setAuth, setOnline, setQueue, setSyncing]);

  return (
    <>
      {/* Relógio e ícones do topo legíveis: escuros no tema claro, claros no escuro (antes saíam brancos no fundo claro). */}
      <StatusBar style={themeMode === "light" ? "dark" : "light"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="vistoria" />
      </Stack>
    </>
  );
}
