import { describe, expect, it } from "vitest";
import { SENDER_NAME_MAX, cleanSenderName, senderPreview } from "./sender-name";

describe("nome do remetente dos e-mails", () => {
  it("tira quebra de linha, sinais de cabeçalho e espaços repetidos", () => {
    expect(cleanSenderName(`Frota  Aurora${String.fromCharCode(13, 10)}Bcc: <x@y.z>`)).toBe("Frota Aurora Bcc xy.z");
    expect(cleanSenderName("  Transportes \"Sol\", Ltda;  ")).toBe("Transportes Sol Ltda");
  });

  it("mantém acentos e limita o tamanho", () => {
    expect(cleanSenderName("Logística São João")).toBe("Logística São João");
    expect([...cleanSenderName("a".repeat(200))]).toHaveLength(SENDER_NAME_MAX);
  });

  it("mostra o remetente como quem recebe vê; vazio usa o nome padrão", () => {
    expect(senderPreview("Frota Aurora")).toBe("Frota Aurora <noreply@hyperfleet.app>");
    expect(senderPreview("   ")).toBe("HyperFleet <noreply@hyperfleet.app>");
    expect(senderPreview("<>@")).toBe("HyperFleet <noreply@hyperfleet.app>");
  });
});
