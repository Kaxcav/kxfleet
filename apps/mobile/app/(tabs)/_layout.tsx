import { Tabs } from "expo-router";

import { historyVisible } from "../../src/features/access/appAccess";
import { useAppStore } from "../../src/store/app";
import { tokens, useColors } from "../../src/ui/theme";

export default function TabsLayout() {
  const colors = useColors();
  const access = useAppStore((state) => state.access);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border, minHeight: 64 },
        tabBarLabelStyle: { fontSize: tokens.typography.size12, fontWeight: tokens.typography.medium },
        tabBarItemStyle: { minHeight: 48 },
      }}
    >
      <Tabs.Screen name="inicio" options={{ title: "Início", tabBarAccessibilityLabel: "Ir para Início", tabBarButtonTestID: "tab-inicio" }} />
      <Tabs.Screen name="historico" options={{ href: historyVisible(access) ? undefined : null, title: "Checklists realizados", tabBarAccessibilityLabel: "Ir para Checklists realizados", tabBarButtonTestID: "tab-historico" }} />
      <Tabs.Screen name="perfil" options={{ title: "Conta", tabBarAccessibilityLabel: "Ir para Conta", tabBarButtonTestID: "tab-perfil" }} />
    </Tabs>
  );
}
