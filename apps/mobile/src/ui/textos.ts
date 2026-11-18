import type { DraftStatus } from "../types";

// Textos e rótulos do aplicativo num só lugar (glossário do produto: "Checklist", "Formulário", "Ativo",
// "Não OK", "N/A", "Situação", "Esperando para enviar"). Módulo puro: sem react-native.

/** "1 checklist" / "2 checklists". */
export function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export const contarChecklists = (count: number): string => plural(count, "checklist", "checklists");
export const contarFotos = (count: number): string => plural(count, "foto", "fotos");
export const contarRespostas = (count: number): string => plural(count, "resposta", "respostas");

const two = (value: number): string => String(value).padStart(2, "0");

/** `dd/MM/aaaa HH:mm` na hora local do aparelho. Data inválida vira `--`. */
export function formatDateTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return `${two(date.getDate())}/${two(date.getMonth() + 1)}/${date.getFullYear()} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** `HH:mm` na hora local. */
export function formatTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "--";
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** Confirmação positiva de salvamento durante o preenchimento. */
export const SALVO_NO_APARELHO = "Salvo neste aparelho";
export const SALVAMENTO_AUTOMATICO = "Suas respostas são salvas automaticamente.";

export function salvoLabel(savedAt: Date | undefined): string {
  return savedAt ? `✓ ${SALVO_NO_APARELHO} às ${formatTime(savedAt)}` : SALVAMENTO_AUTOMATICO;
}

/** Situação de cada checklist neste aparelho (histórico). */
export const SITUACAO_CHECKLIST: Record<DraftStatus, string> = {
  draft: "Rascunho",
  in_progress: "Em andamento",
  completed: "Concluído",
  queued: "Esperando internet",
  syncing: "Enviando",
  synced: "Enviado",
  failed: "Vai tentar de novo",
  rejected: "O sistema não aceitou",
};

export type Intencao = "neutral" | "ok" | "warn" | "fail";

export function situacaoIntent(status: DraftStatus): Intencao {
  if (status === "synced") return "ok";
  if (status === "rejected") return "fail";
  if (status === "failed" || status === "queued") return "warn";
  return "neutral";
}

/** Tipo do ativo (valor cru do contrato) em português. */
export const TIPO_DO_ATIVO: Record<string, string> = {
  tractor: "Cavalo mecânico",
  trailer: "Carreta",
  truck: "Caminhão",
  van: "Van",
  utility: "Utilitário",
  other: "Outro",
};

export function tipoDoAtivo(kind: string | undefined): string {
  if (!kind) return "";
  return TIPO_DO_ATIVO[kind] ?? kind.replace(/_/g, " ");
}

/** Respostas de conformidade (glossário: "Não OK" e "N/A"). */
export const CONFORMIDADE: Record<"ok" | "nok" | "na", string> = { ok: "OK", nok: "Não OK", na: "N/A" };

/** Textos que se repetem em várias telas. */
export const TEXTOS = {
  carregando: "Abrindo…",
  abrindoKxfleet: "Abrindo o HyperFleet…",
  novoChecklist: "Novo checklist",
  iniciarChecklist: "Iniciar checklist",
  continuar: "Continuar",
  voltar: "Voltar",
  cancelar: "Cancelar",
  semConexao: "Sem conexão. Suas respostas continuam salvas neste aparelho.",
  enviarAgora: "Enviar agora",
  assinarComODedo: "Assine com o dedo e toque em Confirmar.",
  assinaturaRegistrada: "Assinatura registrada.",
  limparAssinatura: "Limpar assinatura",
  atualizadoComSucesso: "Tudo atualizado.",
  falhaAoEnviar: "Não foi possível enviar agora. Tente de novo em instantes.",
  funcaoDesligada: "Esta função foi desligada pela sua empresa. Fale com o gestor se precisar dela.",
  entreComInternet: "Para entrar pela primeira vez é preciso estar com internet.",
  senhaEsquecida: "Peça uma nova senha ao responsável da sua empresa ou use o site.",
  semFormularioBaixado: "Nenhum formulário foi baixado para este aparelho. Toque em Atualizar dados, com internet.",
  semFormularioParaOTipo: "Não há formulário para este tipo de veículo. Fale com o gestor.",
  placaNaoEncontrada: "Não achamos esta placa no aparelho. Confira a placa ou toque em Atualizar dados, com internet.",
  qrNaoEncontrado: "Este QR não é de um veículo da sua frota (ou o aparelho ainda não foi atualizado).",
  avisosPronto: "Pronto! Você vai receber avisos neste celular.",
  avisosFalha: "Não foi possível ativar os avisos agora. Tente de novo mais tarde.",
  avisosPara: "Para que serve: avisos de checklist recusado e de O.S.",
  atualizarDados: "Atualizar dados",
  guardadoSemInternet: "Sem internet, o checklist fica guardado e é enviado sozinho.",
  rascunhoNaoEncontrado: "Este checklist não está mais neste aparelho.",
  ok: "Ok",
  anterior: "Anterior",
  confirmar: "Confirmar",
  finalizar: "Finalizar",
  assinarNovamente: "Assinar novamente",
  limparAssinaturaQuadro: "Limpar assinatura",
} as const;

/** Descartar um checklist em andamento (confirmação em dois toques). */
export const DESCARTAR = {
  acao: "Descartar checklist",
  titulo: "Descartar este checklist?",
  confirmar: "Apagar este checklist",
  feito: "Checklist descartado.",
  falha: "Não foi possível descartar agora. Tente de novo; nada foi apagado.",
  jaNaoExiste: "Este checklist não está mais neste aparelho.",
  recusaEnviado: "Este checklist já foi enviado e não pode ser descartado.",
  recusaRecusado: "Este checklist foi recusado pelo sistema e não pode ser descartado. Toque nele para ver o motivo e corrigir.",
  recusaNaFila: "Este checklist já está esperando para enviar e não pode ser descartado. Ele sai sozinho quando houver internet.",
} as const;

/** O que o descarte apaga (e o que não afeta), com a placa e o número de respostas. */
export function descartarPergunta(plate: string | undefined, respostas: number): string {
  const alvo = plate ? `o checklist de ${plate}` : "este checklist";
  return `Vamos apagar neste aparelho ${alvo}: ${contarRespostas(respostas)} e as fotos. Isso não pode ser desfeito. Os checklists que já foram enviados não são afetados.`;
}
