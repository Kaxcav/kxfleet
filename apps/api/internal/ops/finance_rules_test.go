package ops

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestValidateItemExecutionMark(t *testing.T) {
	mode, reason, err := validateItemExecutionMark(MarkExecutedInput{Executed: true})
	if err != nil || mode != "executed" || reason != "" {
		t.Fatalf("esperava executed sem erro, veio mode=%q reason=%q err=%v", mode, reason, err)
	}

	mode, reason, err = validateItemExecutionMark(MarkExecutedInput{NotExecuted: true, NotExecutedReason: "  Peça em falta no estoque  "})
	if err != nil || mode != "not_executed" || reason != "Peça em falta no estoque" {
		t.Fatalf("esperava not_executed com motivo limpo, veio mode=%q reason=%q err=%v", mode, reason, err)
	}

	if _, _, err = validateItemExecutionMark(MarkExecutedInput{NotExecuted: true, NotExecutedReason: "  "}); err == nil {
		t.Fatal("esperava recusa para não executado sem motivo")
	}
	if _, _, err = validateItemExecutionMark(MarkExecutedInput{NotExecuted: true, NotExecutedReason: "ok"}); err == nil {
		t.Fatal("esperava recusa para motivo curto demais")
	}
	if _, _, err = validateItemExecutionMark(MarkExecutedInput{Executed: true, NotExecuted: true, NotExecutedReason: "motivo"}); err == nil {
		t.Fatal("esperava recusa quando executado e não executado vêm marcados juntos")
	}

	mode, _, err = validateItemExecutionMark(MarkExecutedInput{})
	if err != nil || mode != "pending" {
		t.Fatalf("esperava pending ao desmarcar, veio mode=%q err=%v", mode, err)
	}
}

func TestSummarizeAndCheckFinalizeExecution(t *testing.T) {
	now := time.Now()
	items := []wsItem{
		{ID: "i1", Kind: "part", Quantity: 1, PriceCents: 20000, Decision: "accepted", ExecutedAt: &now},
		{ID: "i2", Kind: "service", Quantity: 1, PriceCents: 10000, Decision: "accepted"},
		{ID: "i3", Kind: "service", Quantity: 1, PriceCents: 5000, Decision: "accepted"},
		{ID: "i4", Kind: "part", Quantity: 1, PriceCents: 99900, Decision: "refused"},
	}

	// 0 de 3 decididos: sempre recusado, mesmo com confirmIncomplete=true
	if err := checkFinalizeExecution(3, 0, 0, false); err == nil {
		t.Fatal("esperava recusa para 0 de 3 itens marcados")
	}
	if err := checkFinalizeExecution(3, 0, 0, true); err == nil {
		t.Fatal("esperava recusa para 0 de 3 itens marcados mesmo com confirmIncomplete")
	}

	// 1 executado, 1 não executado com motivo, 1 ainda pendente: falta 1
	parts, services, approved, executed, notExec := summarizeExecution(items, map[string]string{"i2": "Cliente pediu para adiar"})
	if approved != 3 || executed != 1 || notExec != 1 {
		t.Fatalf("contagem incorreta: approved=%d executed=%d notExec=%d", approved, executed, notExec)
	}
	if parts != 20000 || services != 5000 {
		t.Fatalf("valores incorretos (i2 não executado não deve cobrar): parts=%d services=%d", parts, services)
	}
	ex := buildWorkshopExecution(parts, services, approved, executed, notExec)
	if ex.PendingItems != 1 || ex.NotExecutedItems != 1 {
		t.Fatalf("resumo incorreto: %+v", ex)
	}
	err := checkFinalizeExecution(approved, executed, notExec, false)
	var we *wsError
	if !errors.As(err, &we) || we.Code != "incomplete_execution" || we.Extra["pending_items"] != 1 {
		t.Fatalf("esperava incomplete_execution com 1 pendente, veio %v", err)
	}

	// Todos os 3 decididos (1 executado + 2 não executados com motivo): libera e não exige NF de serviços
	parts, services, approved, executed, notExec = summarizeExecution(items, map[string]string{
		"i2": "Cliente pediu para adiar",
		"i3": "Sem ferramenta específica",
	})
	if err := checkFinalizeExecution(approved, executed, notExec, false); err != nil {
		t.Fatalf("esperava liberar finalização quando todos têm decisão, veio %v", err)
	}
	ex = buildWorkshopExecution(parts, services, approved, executed, notExec)
	if ex.PendingItems != 0 || ex.NFServicesRequired {
		t.Fatalf("serviços todos não executados não devem exigir NF de serviços: %+v", ex)
	}
}

func TestCompatibleWorkshopPurposeAndDuplicateMessage(t *testing.T) {
	if !isCompatibleWorkshopPurpose("nf_parts", "nf_services") || !isCompatibleWorkshopPurpose("nf_services", "nf_parts") {
		t.Fatal("mesmo arquivo deve ser aceito para NF de peças e NF de serviços")
	}
	if isCompatibleWorkshopPurpose("quote", "nf_parts") || isCompatibleWorkshopPurpose("boleto", "nf_services") {
		t.Fatal("orçamento ou boleto não deve valer como nota fiscal")
	}
	msg := duplicateWorkshopFileMessage("quote", "nf_parts", true)
	if strings.Contains(msg, "finalidade") || !strings.Contains(msg, "orçamento") || !strings.Contains(msg, "nota fiscal de peças") {
		t.Fatalf("mensagem deve ser clara em português da oficina, veio %q", msg)
	}
}

func TestBillFileDownloadName(t *testing.T) {
	if got := billFileDownloadName(1, "nf_parts", "application/pdf", "269f10ee0d59.pdf", 1, 1, 1); got != "nf-001.pdf" {
		t.Fatalf("esperava nf-001.pdf, veio %q", got)
	}
	if got := billFileDownloadName(7, "nf_services", "application/xml", "nota.XML", 1, 1, 1); got != "nf-007.xml" {
		t.Fatalf("esperava nf-007.xml, veio %q", got)
	}
	if got := billFileDownloadName(1, "nf_parts", "application/pdf", "", 1, 1, 2); got != "nf-001-pecas.pdf" {
		t.Fatalf("esperava nf-001-pecas.pdf, veio %q", got)
	}
	if got := billFileDownloadName(1, "nf_services", "image/jpeg", "foto.jpeg", 1, 1, 2); got != "nf-001-servicos.jpg" {
		t.Fatalf("esperava nf-001-servicos.jpg, veio %q", got)
	}
	if got := billFileDownloadName(12, "nf_parts", "application/pdf", "", 2, 2, 3); got != "nf-012-pecas-2.pdf" {
		t.Fatalf("esperava nf-012-pecas-2.pdf, veio %q", got)
	}
}

func TestNormalizeInvoiceReviewAction(t *testing.T) {
	st, act, note, err := normalizeInvoiceReviewAction("contest_divergence", "  Cobrança acima do aprovado  ")
	if err != nil || st != "contested" || act != "fiscal_invoice.contested" || note != "Cobrança acima do aprovado" {
		t.Fatalf("contestação válida falhou: st=%q act=%q note=%q err=%v", st, act, note, err)
	}
	if _, _, _, err = normalizeInvoiceReviewAction("contest_divergence", "  "); err == nil {
		t.Fatal("contestação sem motivo deve ser recusada")
	}
	st, act, _, err = normalizeInvoiceReviewAction("approve_match", "")
	if err != nil || st != "reconciled" || act != "fiscal_invoice.approved" {
		t.Fatalf("aprovação válida falhou: st=%q act=%q err=%v", st, act, err)
	}
	st, act, _, err = normalizeInvoiceReviewAction("reopen", "")
	if err != nil || st != "" || act != "fiscal_invoice.reopened" {
		t.Fatalf("reabrir válido falhou: st=%q act=%q err=%v", st, act, err)
	}
}
