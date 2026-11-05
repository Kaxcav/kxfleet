import { Redirect } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { useAppStore } from "../src/store/app";
import { useColors } from "../src/ui/theme";

export default function Index() {
  const status = useAppStore((state) => state.authStatus);
  const colors = useColors();
  if (status === "loading") {
    return (
      <View accessibilityLabel="Carregando o kxfleet" style={{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background }}>
        <ActivityIndicator color={colors.primary} size="large" />
      </View>
    );
  }
  if (status === "login") return <Redirect href="/(auth)/login" />;
  if (status === "pin") return <Redirect href="/(auth)/pin" />;
  return <Redirect href="/(tabs)/inicio" />;
}
