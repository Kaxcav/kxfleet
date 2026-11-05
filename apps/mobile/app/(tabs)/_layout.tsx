import { Tabs } from "expo-router";

import { tokens, useColors } from "../../src/ui/theme";

export default function TabsLayout() {
  const colors = useColors();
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
      <Tabs.Screen name="historico" options={{ title: "Histórico", tabBarAccessibilityLabel: "Ir para Histórico", tabBarButtonTestID: "tab-historico" }} />
      <Tabs.Screen name="perfil" options={{ title: "Perfil", tabBarAccessibilityLabel: "Ir para Perfil", tabBarButtonTestID: "tab-perfil" }} />
    </Tabs>
  );
}
