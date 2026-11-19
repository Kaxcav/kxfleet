import { describe, expect, it } from "vitest";
import { buildFormOptions, filterCatalogForms, filterFormOptions, type FormOptionInput } from "./form-options";

describe("buildFormOptions", () => {
  const sample: FormOptionInput[] = [
    { id: "pub-1", name: "Pré-viagem", status: "active", current_version: 2, created_at: "2026-10-01T12:00:00Z" },
    { id: "draft-active", name: "Rascunho XXX", status: "active", current_version: 0, created_at: "2026-11-18T12:00:00Z" },
    { id: "draft-archived", name: "Rascunho arquivado", status: "archived", current_version: 0, created_at: "2026-11-18T12:00:00Z" },
    { id: "arch-pub", name: "Vistoria antiga", status: "archived", current_version: 1, created_at: "2026-05-10T12:00:00Z" },
  ];

  it("exclui rascunhos nunca publicados e, por padrão, também arquivados", () => {
    expect(buildFormOptions(sample)).toEqual([{ value: "pub-1", label: "Pré-viagem" }]);
  });

  it("inclui arquivados já publicados com '(arquivado)' quando includeArchived é verdadeiro", () => {
    expect(buildFormOptions(sample, { includeArchived: true })).toEqual([
      { value: "pub-1", label: "Pré-viagem" },
      { value: "arch-pub", label: "Vistoria antiga (arquivado)" },
    ]);
  });

  it("diferencia formulários publicados com o mesmo nome pela data de criação", () => {
    const duplicated: FormOptionInput[] = [
      { id: "f1", name: "QA Claude - Checklist completo", status: "active", current_version: 1, created_at: "2026-11-10T15:00:00Z" },
      { id: "f2", name: "QA Claude - Checklist completo", status: "active", current_version: 1, created_at: "2026-11-18T15:00:00Z" },
    ];
    expect(buildFormOptions(duplicated)).toEqual([
      { value: "f1", label: "QA Claude - Checklist completo · criado em 10/11/2026" },
      { value: "f2", label: "QA Claude - Checklist completo · criado em 18/11/2026" },
    ]);
  });

  it("diferencia pela versão quando criados no mesmo dia ou sem data", () => {
    const noDate: FormOptionInput[] = [
      { id: "f1", name: "Inspeção", status: "active", current_version: 1 },
      { id: "f2", name: "Inspeção", status: "active", current_version: 3 },
    ];
    expect(buildFormOptions(noDate)).toEqual([
      { value: "f1", label: "Inspeção · v1" },
      { value: "f2", label: "Inspeção · v3" },
    ]);

    const sameDay: FormOptionInput[] = [
      { id: "f1", name: "Inspeção", status: "active", current_version: 3, created_at: "2026-11-18T14:00:00Z" },
      { id: "f2", name: "Inspeção", status: "active", current_version: 1, created_at: "2026-11-18T18:00:00Z" },
    ];
    expect(buildFormOptions(sameDay)).toEqual([
      { value: "f1", label: "Inspeção · v3 · criado em 18/11/2026" },
      { value: "f2", label: "Inspeção · v1 · criado em 18/11/2026" },
    ]);
  });

  it("diferencia pelo horário local quando criados no mesmo dia com a mesma versão", () => {
    const sameDayAndVersion: FormOptionInput[] = [
      { id: "f1", name: "Checklist completo", status: "active", current_version: 1, created_at: "2026-11-19T00:02:00Z" },
      { id: "f2", name: "Checklist completo", status: "active", current_version: 1, created_at: "2026-11-19T00:05:00Z" },
    ];
    expect(buildFormOptions(sameDayAndVersion, { timeZone: "America/Sao_Paulo" })).toEqual([
      { value: "f1", label: "Checklist completo · criado em 18/11/2026 às 21:02" },
      { value: "f2", label: "Checklist completo · criado em 18/11/2026 às 21:05" },
    ]);
  });

  it("desempata com numeração quando nome, versão e horário coincidem", () => {
    const identical: FormOptionInput[] = [
      { id: "f1", name: "Checklist", status: "active", current_version: 1 },
      { id: "f2", name: "Checklist", status: "active", current_version: 1 },
    ];
    expect(buildFormOptions(identical)).toEqual([
      { value: "f1", label: "Checklist · v1 (1)" },
      { value: "f2", label: "Checklist · v1 (2)" },
    ]);
  });
});

describe("filterFormOptions e filterCatalogForms", () => {
  it("filtra opções ignorando maiúsculas e acentos", () => {
    const options = [
      { value: "1", label: "Inspeção Pré-viagem" },
      { value: "2", label: "Vistoria de entrega (arquivado)" },
    ];
    expect(filterFormOptions(options, "PRE-VIAGEM")).toEqual([{ value: "1", label: "Inspeção Pré-viagem" }]);
    expect(filterFormOptions(options, "arquivado")).toEqual([{ value: "2", label: "Vistoria de entrega (arquivado)" }]);
    expect(filterFormOptions(options, "  ")).toHaveLength(2);
  });

  it("filtra o catálogo do Orquestrador mantendo só publicados com o rótulo desambiguado", () => {
    const catalogForms = [
      { id: "f1", name: "Checklist completo", questions: [{ code: "q1" }] },
      { id: "f2", name: "Checklist completo", questions: [{ code: "q2" }] },
      { id: "draft", name: "XXX", questions: [] },
    ];
    const options = buildFormOptions([
      { id: "f1", name: "Checklist completo", status: "active", current_version: 2, created_at: "2026-11-10T12:00:00Z" },
      { id: "f2", name: "Checklist completo", status: "active", current_version: 1, created_at: "2026-11-18T12:00:00Z" },
      { id: "draft", name: "XXX", status: "active", current_version: 0, created_at: "2026-11-18T13:00:00Z" },
    ]);
    expect(filterCatalogForms(catalogForms, options)).toEqual([
      { id: "f1", name: "Checklist completo · criado em 10/11/2026", questions: [{ code: "q1" }] },
      { id: "f2", name: "Checklist completo · criado em 18/11/2026", questions: [{ code: "q2" }] },
    ]);
  });
});
