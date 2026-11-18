/** Nomes dos pontos de ancoragem (`data-tour`) que o menu lateral expõe, um por item. */

/** "/" -> "menu-inicio"; "/modulos/gestao-diaria" -> "menu-modulos-gestao-diaria"; "/checklists" -> "menu-checklists". */
export function menuTourId(path: string): string {
  const slug = path.replace(/^\/+|\/+$/g, "").replace(/\//g, "-");
  return `menu-${slug === "" ? "inicio" : slug}`;
}

/** Pontos fixos do topo e do menu (os mesmos nomes são usados no registro de treinamentos). */
export const TOUR = {
  menuPrincipal: "menu-principal",
  localizador: "localizador-id",
  filtros: "topo-filtros",
  buscar: "topo-buscar",
  aoVivo: "ao-vivo",
  sino: "sino",
  menuUsuario: "menu-usuario",
  inicioResumo: "inicio-resumo",
  inicioAcao: "inicio-acao",
  inicioAlertas: "inicio-alertas",
  configuracoesGrade: "configuracoes-grade",
} as const;
