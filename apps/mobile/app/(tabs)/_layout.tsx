import { Tabs } from "expo-router";

import { historyVisible } from "../../src/features/access/appAccess";
import { useAppStore } from "../../src/store/app";
import { Icon } from "../../src/ui/icons";
import { tokens, useColors, useSurfaceTint } from "../../src/ui/theme";

export default function TabsLayout() {
  const colors = useColors();
  const activeTint = useSurfaceTint();
  const access = useAppStore((state) => state.access);
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: activeTint,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          minHeight: 64,
          paddingTop: tokens.spacing[1],
          paddingBottom: tokens.spacing[1],
        },
        tabBarLabelStyle: { fontSize: tokens.typography.size12, fontWeight: tokens.typography.semibold },
        tabBarItemStyle: { minHeight: 48 },
      }}
    >
      <Tabs.Screen
        name="inicio"
        options={{
          title: "Início",
          tabBarAccessibilityLabel: "Ir para Início",
          tabBarButtonTestID: "tab-inicio",
          tabBarIcon: ({ color, focused }) => <Icon name={focused ? "home" : "home-outline"} size={22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="historico"
        options={{
          href: historyVisible(access) ? undefined : null,
          title: "Checklists realizados",
          tabBarAccessibilityLabel: "Ir para Checklists realizados",
          tabBarButtonTestID: "tab-historico",
          tabBarIcon: ({ color, focused }) => <Icon name={focused ? "clipboard" : "clipboard-outline"} size={22} color={color} />,
        }}
      />
      <Tabs.Screen
        name="perfil"
        options={{
          title: "Conta",
          tabBarAccessibilityLabel: "Ir para Conta",
          tabBarButtonTestID: "tab-perfil",
          tabBarIcon: ({ color, focused }) => <Icon name={focused ? "person" : "person-outline"} size={22} color={color} />,
        }}
      />
    </Tabs>
  );
}
