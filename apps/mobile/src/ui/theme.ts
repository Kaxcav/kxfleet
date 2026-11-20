import { useColorScheme } from "react-native";

import { toRnPalette } from "./color";
import { tokens, type ColorTokens } from "./tokens";

export { tokens, type ColorTokens };

// Os tokens ficam em oklch (iguais aos do site); o React Native só lê hex/rgb, então converte uma vez.
const light = toRnPalette(tokens.light);
const dark = toRnPalette(tokens.dark);

export function useColors(): ColorTokens {
  return useColorScheme() === "light" ? light : dark;
}
