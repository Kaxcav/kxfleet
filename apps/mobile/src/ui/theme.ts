import { useColorScheme } from "react-native";
import { tokens, type ColorTokens } from "ui";

export function useColors(): ColorTokens {
  return useColorScheme() === "light" ? tokens.light : tokens.dark;
}

export { tokens };
