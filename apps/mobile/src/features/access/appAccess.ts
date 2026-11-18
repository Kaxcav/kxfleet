import type { CapturedPhoto, TemplateItem } from "../../types";
import { isOnePerScreen } from "../vistoria/itemTypes";

// Central de controle (SPEC §4): o admin desliga funções do app pela projeção `access` recebida em
// /sync/reference. Este módulo é PURO: traduz a projeção em um booleano por chave `app.*` e decide,
// sem tocar em tela, banco ou rede, o efeito de cada chave. Regra de ouro: chave nunca destrói trabalho
// de campo — rascunho aberto continua abrindo e item de fila já enfileirado não é alterado.

/** Projeção efetiva recebida do servidor (valor de todas as chaves). Ausente/parcial = ligado. */
export interface AccessProjectionLike {
  policy_version?: number;
  modules?: Record<string, boolean> | null;
}

export interface AppAccess {
  /** app.checklists_realizados: aba de histórico. */
  checklistsRealizados: boolean;
  /** app.leitura_codigo: leitor de QR/placa e botão "Ler etiqueta". */
  leituraCodigo: boolean;
  /** app.video: gravação de vídeo. */
  video: boolean;
  /** app.uma_questao_por_tela: fluxo one_per_screen (desligada = fluxo por seções). */
  umaQuestaoPorTela: boolean;
  /** app.replicar_por_placa: split_by_plates (desligada = um único checklist). */
  replicarPorPlaca: boolean;
}

export const APP_ACCESS_KEYS = {
  checklistsRealizados: "app.checklists_realizados",
  leituraCodigo: "app.leitura_codigo",
  video: "app.video",
  umaQuestaoPorTela: "app.uma_questao_por_tela",
  replicarPorPlaca: "app.replicar_por_placa",
} as const satisfies Record<keyof AppAccess, string>;

/** Tudo ligado: padrão sem projeção guardada. */
export const ALL_ON: AppAccess = Object.freeze({
  checklistsRealizados: true,
  leituraCodigo: true,
  video: true,
  umaQuestaoPorTela: true,
  replicarPorPlaca: true,
});

/** Só `false` desliga: chave ausente (ou projeção ausente/parcial) vale ligada. */
export function appAccess(projection?: AccessProjectionLike | null): AppAccess {
  const modules = projection?.modules ?? {};
  const on = (key: string) => modules[key] !== false;
  return {
    checklistsRealizados: on(APP_ACCESS_KEYS.checklistsRealizados),
    leituraCodigo: on(APP_ACCESS_KEYS.leituraCodigo),
    video: on(APP_ACCESS_KEYS.video),
    umaQuestaoPorTela: on(APP_ACCESS_KEYS.umaQuestaoPorTela),
    replicarPorPlaca: on(APP_ACCESS_KEYS.replicarPorPlaca),
  };
}

/** Aba de histórico na navegação (e conteúdo da rota aberta direto). */
export function historyVisible(access: AppAccess): boolean {
  return access.checklistsRealizados;
}

/** Leitor de QR do veículo na escolha do veículo; a busca/digitação da placa continua. */
export function vehicleQrReaderVisible(access: AppAccess): boolean {
  return access.leituraCodigo;
}

/** Botão "Ler etiqueta" do item scan_code; o campo de digitação continua. */
export function codeScanButtonVisible(item: Pick<TemplateItem, "type">, access: AppAccess): boolean {
  return item.type === "scan_code" && access.leituraCodigo;
}

/** Item de vídeo oferece gravar? (Só vídeo; outros tipos de mídia não dependem da chave.) */
export function videoRecordingOffered(item: Pick<TemplateItem, "type">, access: AppAccess): boolean {
  return item.type !== "video" || access.video;
}

/**
 * Vídeo desligado pela empresa: o item obrigatório sem arquivo NÃO bloqueia o envio (a função foi desligada pela
 * própria empresa). Vídeo já gravado antes continua sendo validado (limite/tipo/tamanho) e enviado.
 */
export function waivedByAccess(item: Pick<TemplateItem, "type" | "code">, photos: readonly Pick<CapturedPhoto, "itemCode">[], access?: AppAccess): boolean {
  return item.type === "video" && access !== undefined && !access.video && !photos.some((photo) => photo.itemCode === item.code);
}

/** Fluxo uma-questão-por-tela efetivo: configurado no formulário E a chave ligada. Usado em toda decisão de rota/tela. */
export function usesOnePerScreen(schema: { settings?: { presentation?: string } | null }, access: AppAccess = ALL_ON): boolean {
  return access.umaQuestaoPorTela && isOnePerScreen(schema);
}

/** split_by_plates só vale com a chave ligada; desligada, finalizar gera um único checklist. */
export function splitByPlatesEnabled(schema: { settings?: { split_by_plates?: boolean } | null }, access: AppAccess = ALL_ON): boolean {
  return access.replicarPorPlaca && schema.settings?.split_by_plates === true;
}
