package ops

import (
	"context"
	"fmt"
	"strings"
	"time"

	kxdb "kxfleet/api/internal/platform/db"
)

// NLQInterpretation expõe, de forma auditável, COMO a pergunta em linguagem
// natural foi traduzida para uma consulta agregada. A tradução é determinística
// e restrita às métricas/dimensões allowlistadas de AggregateBi — o usuário vê
// exatamente o que foi consultado, sem caixa-preta.
type NLQInterpretation struct {
	Metric         string `json:"metric"`
	MetricLabel    string `json:"metricLabel"`
	Dimension      string `json:"dimension"`
	DimensionLabel string `json:"dimensionLabel"`
	WindowDays     int    `json:"windowDays"`
	WindowLabel    string `json:"windowLabel"`
	From           string `json:"from,omitempty"`
	To             string `json:"to,omitempty"`
}

// NLQResponse é a resposta da consulta em linguagem natural: a interpretação
// auditável, os pontos agregados reais (com z-score/anomalia de AggregateBi) e
// um resumo textual.
type NLQResponse struct {
	Question       string            `json:"question"`
	Interpretation NLQInterpretation `json:"interpretation"`
	DataPoints     []BiDataPoint     `json:"dataPoints"`
	Answer         string            `json:"answer"`
}

var nlqMetricLabels = map[string]string{
	"rejection_rate":    "Taxa de reprovação",
	"avg_numeric_value": "Valor médio",
	"nok_count":         "Não conformidades",
	"total_count":       "Total de itens",
}

var nlqDimensionLabels = map[string]string{
	"unit":     "por unidade",
	"result":   "por resultado",
	"severity": "por severidade",
}

// AnswerNLQ traduz uma pergunta PT/EN em um BiAggregateRequest restrito às
// métricas e dimensões allowlistadas e responde reaproveitando AggregateBi
// (RLS + z-score). NUNCA gera SQL livre: a pergunta só pode selecionar uma
// métrica/dimensão/janela conhecidas. Como AggregateBi agrega taxas/contagens/
// médias (nunca value_text), nenhum valor sigiloso de resposta é exposto.
func (s *Service) AnswerNLQ(ctx context.Context, scope kxdb.Scope, question string) (NLQResponse, error) {
	raw := strings.TrimSpace(question)
	q := strings.ToLower(raw)
	if q == "" {
		return NLQResponse{}, validationError("faça uma pergunta sobre os checklists (ex.: taxa de reprovação por unidade nos últimos 30 dias)")
	}

	metric := detectNLQMetric(q)
	if metric == "" {
		return NLQResponse{}, validationError("não entendi a métrica: pergunte por taxa de reprovação, não conformidades, valor médio ou total de itens")
	}
	dimension := detectNLQDimension(q)
	windowDays, windowLabel := detectNLQWindow(q)

	req := BiAggregateRequest{Metric: metric, Dimension: dimension}
	if windowDays > 0 {
		to := time.Now().UTC()
		from := to.AddDate(0, 0, -windowDays)
		req.From = from.Format(time.RFC3339Nano)
		req.To = to.Format(time.RFC3339Nano)
	}

	resp, err := s.AggregateBi(ctx, scope, req)
	if err != nil {
		return NLQResponse{}, err
	}

	interp := NLQInterpretation{
		Metric:         metric,
		MetricLabel:    nlqMetricLabels[metric],
		Dimension:      dimension,
		DimensionLabel: nlqDimensionLabels[dimension],
		WindowDays:     windowDays,
		WindowLabel:    windowLabel,
		From:           req.From,
		To:             req.To,
	}
	return NLQResponse{
		Question:       raw,
		Interpretation: interp,
		DataPoints:     resp.DataPoints,
		Answer:         summarizeNLQ(interp, resp.DataPoints),
	}, nil
}

// detectNLQMetric mapeia a pergunta para uma das 4 métricas allowlistadas. A
// ordem resolve ambiguidade (reprovação vence média; não conformidade vence
// contagem genérica).
func detectNLQMetric(q string) string {
	switch {
	case containsAny(q, "reprov", "rejeic", "rejeiç", "rejection", "índice de falha", "indice de falha", "taxa de nok"):
		return "rejection_rate"
	case containsAny(q, "média", "media", "médio", "medio", "average", "avg", "mean"):
		return "avg_numeric_value"
	case containsAny(q, "não conform", "nao conform", "nonconform", "non-conform", " nc ", " ncs", "quantas nok", "quantos nok", "quantidade de nok", "número de nok", "numero de nok", "contagem de nok"):
		return "nok_count"
	case containsAny(q, "total", "quantos itens", "quantidade de itens", "volume", "count", "contagem"):
		return "total_count"
	}
	return ""
}

// detectNLQDimension escolhe a dimensão de agrupamento; default por unidade.
func detectNLQDimension(q string) string {
	switch {
	case containsAny(q, "severidade", "gravidade", "severity", "criticidade"):
		return "severity"
	case containsAny(q, "resultado", "por result", "by result", "por status"):
		return "result"
	case containsAny(q, "unidade", "filial", "pátio", "patio", "oficina", "by unit", "por unit", "local"):
		return "unit"
	}
	return "unit"
}

// detectNLQWindow extrai a janela temporal; 0 = todo o período.
func detectNLQWindow(q string) (int, string) {
	switch {
	case containsAny(q, "hoje", "today", "últimas 24", "ultimas 24"):
		return 1, "hoje"
	case containsAny(q, "7 dias", "últimos 7", "ultimos 7", "última semana", "ultima semana", "last 7", "last week", "semana"):
		return 7, "últimos 7 dias"
	case containsAny(q, "90 dias", "últimos 90", "ultimos 90", "trimestre", "quarter", "last 90"):
		return 90, "últimos 90 dias"
	case containsAny(q, "365 dias", "ano", "último ano", "ultimo ano", "year", "last year"):
		return 365, "último ano"
	case containsAny(q, "30 dias", "últimos 30", "ultimos 30", "último mês", "ultimo mes", "mês", "mes", "month", "last 30"):
		return 30, "últimos 30 dias"
	}
	return 0, "todo o período"
}

func containsAny(haystack string, needles ...string) bool {
	for _, n := range needles {
		if strings.Contains(haystack, n) {
			return true
		}
	}
	return false
}

func summarizeNLQ(interp NLQInterpretation, points []BiDataPoint) string {
	head := fmt.Sprintf("%s %s (%s)", interp.MetricLabel, interp.DimensionLabel, interp.WindowLabel)
	if len(points) == 0 {
		return head + ": sem dados no período."
	}
	anomalies := 0
	for _, p := range points {
		if p.Anomaly {
			anomalies++
		}
	}
	top := points[0]
	return fmt.Sprintf("%s: destaque %s com %s. %d grupo(s); %d anomalia(s) (z>=2).",
		head, top.Label, formatNLQValue(interp.Metric, top.Value), len(points), anomalies)
}

func formatNLQValue(metric string, v float64) string {
	switch metric {
	case "rejection_rate":
		return fmt.Sprintf("%.2f%%", v)
	case "avg_numeric_value":
		return fmt.Sprintf("%.2f", v)
	default:
		return fmt.Sprintf("%d", int(v))
	}
}
