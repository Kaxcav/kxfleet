package ops

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"math"
	"strings"
	"time"

	// Decoders registrados para image.Decode (JPEG/PNG são os tipos aceitos no upload).
	_ "image/jpeg"
	_ "image/png"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/access"
	kxdb "kxfleet/api/internal/platform/db"
)

// PhotoFetcher lê os bytes e o content-type de um objeto do storage por object_key.
// Compatível com s3.Client.GetBytes. Injetado via Service.SetPhotoFetcher.
type PhotoFetcher func(ctx context.Context, key string) ([]byte, string, error)

// VisionBox é uma bounding box normalizada (0..1) de um achado na imagem.
type VisionBox struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
	W float64 `json:"w"`
	H float64 `json:"h"`
}

// VisionDetection é um achado de análise de imagem persistido e auditável.
type VisionDetection struct {
	ID          string     `json:"id"`
	ChecklistID string     `json:"checklistId"`
	PhotoID     string     `json:"photoId"`
	ItemCode    string     `json:"itemCode"`
	ModelID     string     `json:"modelId,omitempty"`
	Provider    string     `json:"provider"`
	Label       string     `json:"label"`
	Score       float64    `json:"score"`
	Severity    string     `json:"severity"`
	Bbox        *VisionBox `json:"bbox,omitempty"`
	Status      string     `json:"status"`
	NCID        string     `json:"ncId,omitempty"`
	CreatedAt   time.Time  `json:"createdAt"`
}

// VisionAnalysisReport resume uma execução de análise sobre as fotos do checklist.
type VisionAnalysisReport struct {
	ChecklistID    string            `json:"checklistId"`
	Provider       string            `json:"provider"`
	PhotosAnalyzed int               `json:"photosAnalyzed"`
	Detections     []VisionDetection `json:"detections"`
	Blocked        bool              `json:"blocked"`
}

// rawDetection é o achado bruto devolvido por um VisionProvider, antes de persistir.
type rawDetection struct {
	Label    string
	Score    float64
	Severity string
	Bbox     *VisionBox
}

// VisionProvider é o ponto de extensão para um modelo de visão. O provider
// embutido analisa QUALIDADE/legibilidade real da foto; um modelo externo
// (detecção de avaria, OCR de placa/hodômetro) implementa a mesma interface e é
// selecionado por ml_models.provider — sem fingir resultado quando ausente.
type VisionProvider interface {
	Name() string
	Analyze(data []byte, contentType string) ([]rawDetection, error)
}

// builtinQualityProvider computa sinais reais da imagem (resolução, luminância
// média e nitidez) para barrar foto ilegível como evidência de inspeção.
type builtinQualityProvider struct{}

func (builtinQualityProvider) Name() string { return "builtin-quality" }

func (builtinQualityProvider) Analyze(data []byte, _ string) ([]rawDetection, error) {
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		// Imagem corrompida/ilegível é um achado real (evidência inválida), não erro.
		return []rawDetection{{Label: "foto_ilegivel", Score: 1, Severity: "critical"}}, nil
	}
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	findings := []rawDetection{}

	minDim := w
	if h < minDim {
		minDim = h
	}
	if minDim < 480 {
		findings = append(findings, rawDetection{Label: "resolucao_insuficiente", Score: clampScore(float64(480-minDim) / 480.0), Severity: "medium"})
	}

	meanLum, sharpness := imageStats(img, b)
	switch {
	case meanLum < 0.16:
		findings = append(findings, rawDetection{Label: "foto_muito_escura", Score: clampScore((0.16 - meanLum) / 0.16), Severity: "high"})
	case meanLum > 0.93:
		findings = append(findings, rawDetection{Label: "foto_estourada", Score: clampScore((meanLum - 0.93) / 0.07), Severity: "medium"})
	}
	if sharpness < 0.012 {
		findings = append(findings, rawDetection{Label: "foto_borrada", Score: clampScore((0.012 - sharpness) / 0.012), Severity: "high"})
	}
	return findings, nil
}

// imageStats amostra a imagem em grade (custo ~constante em imagens grandes) e
// devolve a luminância média (0..1) e a nitidez média (energia de gradiente).
func imageStats(img image.Image, b image.Rectangle) (meanLum, sharpness float64) {
	w, h := b.Dx(), b.Dy()
	if w < 2 || h < 2 {
		return 0, 0
	}
	const target = 160
	stepX := w / target
	if stepX < 1 {
		stepX = 1
	}
	stepY := h / target
	if stepY < 1 {
		stepY = 1
	}
	lumAt := func(x, y int) float64 {
		r, g, bl, _ := img.At(b.Min.X+x, b.Min.Y+y).RGBA()
		return (0.299*float64(r) + 0.587*float64(g) + 0.114*float64(bl)) / 65535.0
	}
	var sumLum, sumGrad float64
	var nLum, nGrad int
	for y := 0; y < h; y += stepY {
		for x := 0; x < w; x += stepX {
			l := lumAt(x, y)
			sumLum += l
			nLum++
			if x+stepX < w {
				sumGrad += math.Abs(l - lumAt(x+stepX, y))
				nGrad++
			}
		}
	}
	if nLum > 0 {
		meanLum = sumLum / float64(nLum)
	}
	if nGrad > 0 {
		sharpness = sumGrad / float64(nGrad)
	}
	return meanLum, sharpness
}

func clampScore(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 1 {
		return 1
	}
	return math.Round(v*10000) / 10000
}

// AnalyzeChecklistVision roda o provider de visão sobre as fotos reais do
// checklist (lidas do storage), persiste as detecções (RLS por tenant) e marca
// a execução no modelo. Quando o modelo tem auto_block_on_critical e há achado
// crítico, o relatório sinaliza bloqueio. Sem fotos, erro claro — nada inventado.
func (s *Service) AnalyzeChecklistVision(ctx context.Context, scope kxdb.Scope, checklistID, modelID string) (VisionAnalysisReport, error) {
	cid, err := uuid.Parse(strings.TrimSpace(checklistID))
	if err != nil {
		return VisionAnalysisReport{}, validationError("checklistId inválido")
	}
	if s.photos == nil {
		return VisionAnalysisReport{}, errors.New("ops: leitor de fotos não configurado (SetPhotoFetcher)")
	}

	provider := builtinQualityProvider{}
	report := VisionAnalysisReport{ChecklistID: cid.String(), Provider: provider.Name(), Detections: []VisionDetection{}}

	type photoRow struct {
		id          uuid.UUID
		itemCode    string
		key         string
		completedAt time.Time
	}

	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var modelUUID *uuid.UUID
		autoBlock := false
		if id := strings.TrimSpace(modelID); id != "" {
			mu, perr := uuid.Parse(id)
			if perr != nil {
				return validationError("modelId inválido")
			}
			if e := tx.QueryRow(ctx, `select auto_block_on_critical from ml_models where id = $1`, mu).Scan(&autoBlock); e != nil {
				if errors.Is(e, pgx.ErrNoRows) {
					return validationError("modelo não encontrado")
				}
				return e
			}
			modelUUID = &mu
		}

		rows, e := tx.Query(ctx, `select id, coalesce(item_code, ''), object_key, completed_at
			from checklist_photos where checklist_id = $1 order by created_at`, cid)
		if e != nil {
			return e
		}
		var photos []photoRow
		for rows.Next() {
			var p photoRow
			if e := rows.Scan(&p.id, &p.itemCode, &p.key, &p.completedAt); e != nil {
				rows.Close()
				return e
			}
			photos = append(photos, p)
		}
		rows.Close()
		if e := rows.Err(); e != nil {
			return e
		}
		if len(photos) == 0 {
			return validationError("checklist sem fotos para analisar")
		}
		report.PhotosAnalyzed = len(photos)

		for _, p := range photos {
			data, ct, fe := s.photos(ctx, p.key)
			if fe != nil {
				return fmt.Errorf("ops: ler foto %s: %w", p.key, fe)
			}
			raws, ae := provider.Analyze(data, ct)
			if ae != nil {
				return ae
			}
			for _, rd := range raws {
				bboxJSON := []byte("null")
				if rd.Bbox != nil {
					bboxJSON, _ = json.Marshal(rd.Bbox)
				}
				var modelArg any
				if modelUUID != nil {
					modelArg = *modelUUID
				}
				det := VisionDetection{
					ChecklistID: cid.String(), PhotoID: p.id.String(), ItemCode: p.itemCode,
					Provider: provider.Name(), Label: rd.Label, Score: rd.Score, Severity: rd.Severity,
					Bbox: rd.Bbox, Status: "pending",
				}
				if modelUUID != nil {
					det.ModelID = modelUUID.String()
				}
				var detID uuid.UUID
				var detCreated time.Time
				if e := tx.QueryRow(ctx, `
					insert into vision_detections
					  (tenant_id, checklist_id, completed_at, photo_id, item_code, model_id, provider, label, score, severity, bbox, status)
					values (nullif(current_setting('app.tenant_id', true), '')::uuid, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, 'pending')
					returning id, created_at`,
					cid, p.completedAt, p.id, p.itemCode, modelArg, provider.Name(), rd.Label, rd.Score, rd.Severity, string(bboxJSON),
				).Scan(&detID, &detCreated); e != nil {
					return e
				}
				det.ID = detID.String()
				det.CreatedAt = detCreated
				report.Detections = append(report.Detections, det)
				if autoBlock && rd.Severity == "critical" {
					report.Blocked = true
				}
			}
		}

		if modelUUID != nil {
			if _, e := tx.Exec(ctx, `update ml_models set last_run_at = now(), updated_at = now() where id = $1`, *modelUUID); e != nil {
				return e
			}
		}
		return nil
	})
	if err != nil {
		return VisionAnalysisReport{}, err
	}
	return report, nil
}

// ListVisionDetections devolve as detecções de um checklist (RLS por tenant).
func (s *Service) ListVisionDetections(ctx context.Context, scope kxdb.Scope, checklistID string) ([]VisionDetection, error) {
	cid, err := uuid.Parse(strings.TrimSpace(checklistID))
	if err != nil {
		return nil, validationError("checklistId inválido")
	}
	out := []VisionDetection{}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, e := tx.Query(ctx, `
			select id, checklist_id, photo_id, item_code, coalesce(model_id::text, ''), provider, label, score, severity,
			       bbox, status, coalesce(nc_id::text, ''), created_at
			from vision_detections where checklist_id = $1 order by created_at`, cid)
		if e != nil {
			return e
		}
		defer rows.Close()
		for rows.Next() {
			var d VisionDetection
			var bboxRaw []byte
			if e := rows.Scan(&d.ID, &d.ChecklistID, &d.PhotoID, &d.ItemCode, &d.ModelID, &d.Provider, &d.Label,
				&d.Score, &d.Severity, &bboxRaw, &d.Status, &d.NCID, &d.CreatedAt); e != nil {
				return e
			}
			if len(bboxRaw) > 0 && string(bboxRaw) != "null" {
				var box VisionBox
				if json.Unmarshal(bboxRaw, &box) == nil {
					d.Bbox = &box
				}
			}
			out = append(out, d)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// ReviewVisionDetection aplica a revisão humana (confirm/reject). Confirmar um
// achado crítico abre uma não conformidade real no veículo do checklist.
func (s *Service) ReviewVisionDetection(ctx context.Context, scope kxdb.Scope, detectionID, decision string) (VisionDetection, error) {
	did, err := uuid.Parse(strings.TrimSpace(detectionID))
	if err != nil {
		return VisionDetection{}, validationError("detectionId inválido")
	}
	var newStatus string
	switch strings.ToLower(strings.TrimSpace(decision)) {
	case "confirm", "confirmar", "confirmado":
		newStatus = "confirmed"
	case "reject", "rejeitar", "rejeitado", "dismiss":
		newStatus = "rejected"
	default:
		return VisionDetection{}, validationError("decisão inválida: use confirm ou reject")
	}

	// Central de controle (ia.abrir_nc): desligada, confirmar a detecção NÃO abre NC
	// (o achado é confirmado e as NCs já abertas continuam valendo). Lido ANTES da
	// transação: um erro de leitura não pode abortar a tx da revisão.
	openNC := true
	if newStatus == "confirmed" {
		on, perr := s.keyEnabled(ctx, scope.TenantID, access.KeyIAAbrirNC)
		if perr != nil {
			return VisionDetection{}, perr
		}
		openNC = on
	}

	var out VisionDetection
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var checklistID uuid.UUID
		var itemCode, label, severity, curStatus string
		// FOR UPDATE serializa revisões concorrentes do mesmo achado: uma segunda
		// requisição 'confirm' bloqueia até o commit da primeira e então lê o
		// status já alterado, evitando dupla abertura de NC (TOCTOU).
		e := tx.QueryRow(ctx, `select checklist_id, item_code, label, severity, status
			from vision_detections where id = $1 for update`, did).Scan(&checklistID, &itemCode, &label, &severity, &curStatus)
		if errors.Is(e, pgx.ErrNoRows) {
			return validationError("detecção não encontrada")
		}
		if e != nil {
			return e
		}
		if curStatus != "pending" {
			return validationError("detecção já revisada")
		}

		var ncArg any
		if newStatus == "confirmed" && severity == "critical" && openNC {
			var unitID *uuid.UUID
			var vehicleID uuid.UUID
			var completedAt time.Time
			e := tx.QueryRow(ctx, `
				select c.unit_id, cv.vehicle_id, c.completed_at
				  from checklists c
				  join checklist_vehicles cv
				    on cv.checklist_id = c.id and cv.completed_at = c.completed_at and cv.role = 'primary'
				 where c.id = $1`, checklistID).Scan(&unitID, &vehicleID, &completedAt)
			switch {
			case errors.Is(e, pgx.ErrNoRows):
				// Checklist sem veículo primário: confirma o achado sem abrir NC.
			case e != nil:
				return e
			default:
				var nc uuid.UUID
				if e := tx.QueryRow(ctx, `
					insert into nonconformities (tenant_id, unit_id, checklist_id, completed_at, vehicle_id, item_code, severity, status, note)
					values (nullif(current_setting('app.tenant_id', true), '')::uuid, $1, $2, $3, $4, $5, 'critical', 'open', $6)
					returning id`,
					unitID, checklistID, completedAt, vehicleID, itemCode, "IA Visual: "+label,
				).Scan(&nc); e != nil {
					return e
				}
				ncArg = nc
			}
		}

		var bboxRaw []byte
		var ncOut string
		if e := tx.QueryRow(ctx, `
			update vision_detections
			   set status = $1, nc_id = $2, reviewed_by = nullif($3, '')::uuid, reviewed_at = now(), updated_at = now()
			 where id = $4
			returning id, checklist_id, photo_id, item_code, coalesce(model_id::text, ''), provider, label, score, severity, bbox, status, coalesce(nc_id::text, ''), created_at`,
			newStatus, ncArg, scope.UserID.String(), did,
		).Scan(&out.ID, &out.ChecklistID, &out.PhotoID, &out.ItemCode, &out.ModelID, &out.Provider, &out.Label,
			&out.Score, &out.Severity, &bboxRaw, &out.Status, &ncOut, &out.CreatedAt); e != nil {
			return e
		}
		out.NCID = ncOut
		if len(bboxRaw) > 0 && string(bboxRaw) != "null" {
			var box VisionBox
			if json.Unmarshal(bboxRaw, &box) == nil {
				out.Bbox = &box
			}
		}
		return nil
	})
	if err != nil {
		return VisionDetection{}, err
	}
	return out, nil
}
