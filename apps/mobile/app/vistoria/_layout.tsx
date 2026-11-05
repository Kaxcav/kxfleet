import { Stack } from "expo-router";

import { useColors } from "../../src/ui/theme";

export default function InspectionLayout() {
  const colors = useColors();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />;
}
