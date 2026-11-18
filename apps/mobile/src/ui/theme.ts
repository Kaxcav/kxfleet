import { useColorScheme } from "react-native";

import { tokens, type ColorTokens } from "./tokens";

export { tokens, type ColorTokens };

export function useColors(): ColorTokens {
  return useColorScheme() === "light" ? tokens.light : tokens.dark;
}
