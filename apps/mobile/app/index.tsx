import { Redirect } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";

import { useAppStore } from "../src/store/app";
import { BrandMark } from "../src/ui/brand";
import { TEXTOS } from "../src/ui/textos";
import { tokens, useColors } from "../src/ui/theme";

export default function Index() {
  const status = useAppStore((state) => state.authStatus);
  const colors = useColors();
  if (status === "loading") {
    return (
      <View accessibilityLabel="Carregando o HyperFleet" style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: tokens.spacing[3], backgroundColor: colors.background }}>
        <BrandMark size={64} />
        <ActivityIndicator color={colors.primary} size="large" />
        <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16 }}>{TEXTOS.abrindoKxfleet}</Text>
      </View>
    );
  }
  if (status === "login") return <Redirect href="/(auth)/login" />;
  if (status === "pin") return <Redirect href="/(auth)/pin" />;
  return <Redirect href="/(tabs)/inicio" />;
}
