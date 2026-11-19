import { describe, expect, it } from "vitest";
import { firstQuestionError, questionError, sectionQuestionErrors, type ValidationContext } from "./validation";
import { answer, item, options, schemaOf, text } from "./test-helpers";
import type { FillFile } from "./types";

const NOW = new Date(2026, 10, 18, 10, 0);
const ctx = (files: FillFile[] = [], legacy = false): ValidationContext => ({ files, legacy, now: NOW });
const file = (itemCode: string | null, status: FillFile["status"] = "done"): FillFile => ({ id: `${itemCode}-${status}`, itemCode, name: "f.jpg", contentType: "image/jpeg", bytes: 10, status, progress: 100 });

describe("mensagens da plataforma anterior", () => {
  it("obrigatória vazia", () => {
    expect(questionError(item({ code: "a", type: "text" }), undefined, ctx())).toBe("Questão obrigatória, responda para continuar.");
    expect(questionError(item({ code: "a", type: "text" }), text("   "), ctx())).toBe("Questão obrigatória, responda para continuar.");
    expect(questionError(item({ code: "a", type: "text", required: false }), undefined, ctx())).toBeUndefined();
  });

  it("mínimo de caracteres", () => {
    const i = item({ code: "a", type: "text", config: { min_length: 5 } });
    expect(questionError(i, text("abc"), ctx())).toBe("Preenchimento inválido. Mínimo 5 caracteres.");
    expect(questionError(i, text("abcde"), ctx())).toBeUndefined();
  });

  it("e-mail", () => {
    const i = item({ code: "e", type: "email_address" });
    expect(questionError(i, text("joao.gmail.com"), ctx())).toBe("Campo deve conter um e-mail.");
    expect(questionError(i, text("joao@gmail.com"), ctx())).toBeUndefined();
  });

  it("data e data/hora: passado bloqueado (hoje passa, ontem não) e limite de dias", () => {
    const d = item({ code: "d", type: "date_only", config: { block_past_date: true, limit_days: 3 } });
    expect(questionError(d, text("2026-11-18"), ctx())).toBeUndefined();
    expect(questionError(d, text("2026-11-17"), ctx())).toBe("A data informada não é permitida.");
    expect(questionError(d, text("2026-11-22"), ctx())).toBe("A data informada não é permitida.");
    const t = item({ code: "t", type: "date_time", config: { block_past_date: true } });
    expect(questionError(t, text("2026-11-17T10:00:00-03:00"), ctx())).toBe("A data/hora informada não é permitida.");
  });

  it("foto: quantidade exata, singular e plural, e acima do limite", () => {
    const one = item({ code: "f", type: "photo", config: { media_min: 1, media_limit: 1 } });
    expect(questionError(one, undefined, ctx())).toBe("Para prosseguir, você precisa anexar 1 foto.");
    const three = item({ code: "f", type: "photo", config: { media_min: 3, media_limit: 3 } });
    expect(questionError(three, undefined, ctx([file("f")]))).toBe("Para prosseguir, você precisa anexar 3 fotos.");
    expect(questionError(three, undefined, ctx([file("f"), file("f"), file("f"), file("f")]))).toBe("Você atingiu o número máximo de fotos. Exclua uma ou mais fotos para anexar novamente.");
    expect(questionError(three, undefined, ctx([file("f"), file("f"), file("f")]))).toBeUndefined();
  });

  it("arquivo: quantidade a enviar; opcional vazio passa, mas com algum e abaixo do mínimo, erro", () => {
    const a = item({ code: "a", type: "attachment", required: false, config: { media_min: 2 } });
    expect(questionError(a, undefined, ctx())).toBeUndefined();
    expect(questionError(a, undefined, ctx([file("a")]))).toBe("Para prosseguir, você precisa enviar 2 arquivos.");
  });

  it("itens: quantidade 0 não é aceita", () => {
    const p = item({ code: "p", type: "part_items" });
    const rows = answer({ valueJson: { items: [{ description: "Filtro", quantity: 0 }] } });
    expect(questionError(p, rows, ctx())).toBe("Quantidade 0 não são aceitos.\nInforme a quantidade ou remova os itens não desejados.");
  });
});

describe("regras por tipo", () => {
  it("formulário antigo nunca cobrou foto obrigatória", () => {
    const f = item({ code: "f", type: "photo" });
    expect(questionError(f, undefined, ctx([], true))).toBeUndefined();
    expect(questionError(f, undefined, ctx([], false))).toBe("Questão obrigatória, responda para continuar.");
  });

  it("arquivo com falha no envio trava a questão com instrução clara", () => {
    const f = item({ code: "f", type: "photo", required: false });
    expect(questionError(f, undefined, ctx([file("f", "error")]))).toContain("Tentar de novo");
  });

  it("escolha com opção de atenção não pede observação, mas pede foto quando configurada", () => {
    const c = item({ code: "c", type: "single_choice", photo_required_on_nok: true, options: [{ code: "n", label: "Não", attention: true }, { code: "s", label: "Sim", attention: false }] });
    expect(questionError(c, options("n"), ctx())).toBe("Tire uma foto de “c”.");
    expect(questionError(c, options("n"), ctx([file("c")]))).toBeUndefined();
    expect(questionError(c, options("s"), ctx())).toBeUndefined();
  });

  it("OK/Não OK: o Não OK pede a descrição do problema", () => {
    const c = item({ code: "c", type: "ok_nok" });
    expect(questionError(c, answer({ answer: "nok" }), ctx())).toBe("Descreva a não conformidade em “c”.");
    expect(questionError(c, answer({ answer: "nok", valueText: "pneu careca" }), ctx())).toBeUndefined();
    expect(questionError(c, answer({ answer: "ok" }), ctx())).toBeUndefined();
  });

  it("apontamentos: avalia todos e exige nota quando configurado", () => {
    const o = item({ code: "o", type: "os_appointment", config: { note_required_on_nok: true, appointments: [{ code: "a1", label: "Freio", critical: false }, { code: "a2", label: "Luz", critical: false }] } });
    const partial = answer({ valueJson: { appointments: [{ code: "a1", ok: true }] } });
    expect(questionError(o, partial, ctx())).toBe("Avalie o apontamento “Luz” em “o”.");
    const noNote = answer({ valueJson: { appointments: [{ code: "a1", ok: false }, { code: "a2", ok: true }] } });
    expect(questionError(o, noNote, ctx())).toBe("Descreva o apontamento não OK “Freio” em “o”.");
    const fine = answer({ valueJson: { appointments: [{ code: "a1", ok: false, note: "vaza" }, { code: "a2", ok: true }] } });
    expect(questionError(o, fine, ctx())).toBeUndefined();
  });

  it("número inválido, nota fora de 1 a 5 e hora inválida", () => {
    expect(questionError(item({ code: "n", type: "decimal" }), answer({ valueNumber: null, numberInput: "1,2,3", numberInvalid: true }), ctx())).toContain("Informe um número válido");
    expect(questionError(item({ code: "r", type: "rating" }), answer({ valueNumber: 7, numberInput: "7" }), ctx())).toBe("Escolha uma nota de 1 a 5 em “r”.");
    expect(questionError(item({ code: "h", type: "time_only" }), text("25:00"), ctx())).toContain("hora válida");
  });

  it("apresentação nunca tem erro", () => {
    expect(questionError(item({ code: "i", type: "intro" }), undefined, ctx())).toBeUndefined();
  });

  it("numérico aceita só inteiro e valores decimais continuam aceitando vírgula", () => {
    const inteiro = item({ code: "num", label: "Eixos", type: "number" });
    expect(questionError(inteiro, answer({ valueNumber: 4, numberInput: "4" }), ctx())).toBeUndefined();
    expect(questionError(inteiro, answer({ valueNumber: 2.5, numberInput: "2,5" }), ctx())).toBe("Informe um número inteiro (sem vírgula) em “Eixos”.");
    expect(questionError(inteiro, answer({ valueNumber: null, numberInput: "2,5", numberInvalid: true }), ctx())).toBe("Informe um número inteiro (sem vírgula) em “Eixos”.");

    const dec = item({ code: "dec", label: "Litros", type: "decimal" });
    expect(questionError(dec, answer({ valueNumber: 2.5, numberInput: "2,5" }), ctx())).toBeUndefined();
  });

  it("placa/chassi, selecionar placa e ler etiqueta validam formatos esperados", () => {
    const pc = item({ code: "pc", label: "Placa ou chassi", type: "plate_chassis" });
    expect(questionError(pc, text("12"), ctx())).toContain("chassi com 17 caracteres");
    expect(questionError(pc, text("9BWZZZ377VT00425I"), ctx())).toContain("I, O nem Q");
    expect(questionError(pc, text("ABC1D23"), ctx())).toBeUndefined();
    expect(questionError(pc, text("9BWZZZ377VT004251"), ctx())).toBeUndefined();

    const sp = item({ code: "sp", label: "Placa", type: "select_plate" });
    expect(questionError(sp, text("12"), ctx())).toContain("ABC1234");
    expect(questionError(sp, text("ABC1234"), ctx())).toBeUndefined();
    expect(questionError(sp, text("ABC1D23"), ctx())).toBeUndefined();

    const etq = item({ code: "etq", label: "Etiqueta", type: "scan_code" });
    expect(questionError(etq, text("LACRE-12"), ctx())).toBeUndefined();
  });

  it("itens/peças recusam quantidade menor que 1", () => {
    const p = item({ code: "p", type: "part_items" });
    expect(questionError(p, answer({ valueJson: { items: [{ description: "Filtro", quantity: 0.5 }] } }), ctx())).toContain("quantidade mínima de cada item é 1");
    expect(questionError(p, answer({ valueJson: { items: [{ description: "Filtro", quantity: 1 }] } }), ctx())).toBeUndefined();
  });
});

describe("validação por seção", () => {
  it("devolve todas as questões pendentes da seção atual sem misturar outras seções", () => {
    const multiSection = {
      sections: [
        { code: "s1", label: "Seção 1", items: [item({ code: "q1", type: "text" }), item({ code: "q2", type: "number", label: "Qtd" })] },
        { code: "s2", label: "Seção 2", items: [item({ code: "q3", type: "text" })] },
      ],
    };
    const errors = sectionQuestionErrors(multiSection, "s1", { q2: answer({ valueNumber: 2.5, numberInput: "2,5" }) }, [], NOW);
    expect(errors).toEqual({
      q1: "Questão obrigatória, responda para continuar.",
      q2: "Informe um número inteiro (sem vírgula) em “Qtd”.",
    });
    expect(sectionQuestionErrors(multiSection, "s1", { q1: text("ok"), q2: answer({ valueNumber: 2, numberInput: "2" }) }, [], NOW)).toEqual({});
  });
});

describe("primeira questão com erro", () => {
  const schema = schemaOf([item({ code: "a", type: "text" }), item({ code: "b", type: "text" })]);
  it("aponta a primeira do caminho; todas válidas = sem erro", () => {
    expect(firstQuestionError(schema, { a: text("x") }, [], NOW)).toEqual({ code: "b", message: "Questão obrigatória, responda para continuar." });
    expect(firstQuestionError(schema, { a: text("x"), b: text("y") }, [], NOW)).toBeUndefined();
  });
});
