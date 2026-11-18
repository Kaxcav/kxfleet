package checklist

// SetAnswerScan troca o lote e o teto da varredura do filtro por questão (só testes).
func SetAnswerScan(batch, maxBatches int) (restore func()) {
	b, m := answerScanBatch, answerScanMaxBatches
	answerScanBatch, answerScanMaxBatches = batch, maxBatches
	return func() { answerScanBatch, answerScanMaxBatches = b, m }
}
