// "Recolhido (só ícones)" (compact) e "Menu recolhido" (floating) faziam exatamente o mesmo no
// site: o shell e a tela de não conformidades tratam os dois como menu recolhido. Por isso o campo
// só oferece "Aberto" e "Recolhido (só ícones)". Quem já tinha "floating" gravado continua com o
// menu recolhido e vê a opção "Recolhido (só ícones)" marcada.
export type SidebarStyle = "expanded" | "compact" | "floating";
export type SidebarChoice = "expanded" | "compact";

export const SIDEBAR_CHOICES: readonly { value: SidebarChoice; label: string }[] = [
  { value: "expanded", label: "Aberto" },
  { value: "compact", label: "Recolhido (só ícones)" },
];

export function sidebarChoice(style: SidebarStyle): SidebarChoice {
  return style === "expanded" ? "expanded" : "compact";
}
