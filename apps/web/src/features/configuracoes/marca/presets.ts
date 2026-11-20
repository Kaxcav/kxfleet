// Cores prontas da tela de aparência. A cor do tema claro tem de passar na regra de contraste do
// servidor (veja cor.ts), senão o botão Salvar fica desligado depois de escolher a cor pronta.
export interface CorporateThemePreset {
  id: string;
  label: string;
  lightOklch: string;
  darkOklch: string;
  badge: string;
}

export const CORPORATE_PRESETS: readonly CorporateThemePreset[] = [
  {
    id: "sada-green",
    label: "Verde Esmeralda",
    lightOklch: "oklch(0.50 0.155 152)",
    darkOklch: "oklch(0.68 0.17 152)",
    badge: "Padrão",
  },
  {
    id: "sada-esg",
    label: "Verde ESG",
    lightOklch: "oklch(0.50 0.16 145)",
    darkOklch: "oklch(0.70 0.16 145)",
    badge: "ESG",
  },
  {
    id: "m365-azure",
    label: "Azul corporativo",
    lightOklch: "oklch(0.55 0.15 250)",
    darkOklch: "oklch(0.68 0.15 255)",
    badge: "Azul",
  },
  {
    id: "executive-slate",
    label: "Carbono Industrial",
    lightOklch: "oklch(0.42 0.05 250)",
    darkOklch: "oklch(0.68 0.05 250)",
    badge: "Industrial",
  },
];
