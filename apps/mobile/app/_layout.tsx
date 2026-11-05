import NetInfo from "@react-native-community/netinfo";
import * as Sentry from "@sentry/react-native";
import { Stack } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { hasPin, restoreSession } from "../src/api/session";
import { initializeDatabase, countPending } from "../src/db/database";
import { synchronize } from "../src/sync";
import { useAppStore } from "../src/store/app";
import { useColors } from "../src/ui/theme";

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
if (sentryDsn) Sentry.init({ dsn: sentryDsn, enableAutoSessionTracking: true });

export default function RootLayout() {
  const colors = useColors();
  const setAuth = useAppStore((state) => state.setAuth);
  const setOnline = useAppStore((state) => state.setOnline);
  const setQueue = useAppStore((state) => state.setQueue);
  const setSyncing = useAppStore((state) => state.setSyncing);

  useEffect(() => {
    let mounted = true;
    const refreshQueue = async () => setQueue(await countPending());
    const runSync = async (reference = false) => {
      const online = useAppStore.getState().online;
      if (!online || useAppStore.getState().syncing) return;
      setSyncing(true);
      try { await synchronize(online, reference); } catch { /* telas exibem o estado persistido e permitem retry */ }
      if (mounted) {
        setSyncing(false);
        await refreshQueue();
      }
    };
    const boot = async () => {
      initializeDatabase();
      const session = await restoreSession();
      const pinExists = await hasPin();
      if (mounted) setAuth(session ? (pinExists ? "pin" : "pin") : "login", session);
      await refreshQueue();
      if (session) void runSync(true);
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
