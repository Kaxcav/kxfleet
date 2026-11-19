package checklist

// ingest.go — POST /sync/batches (Parte 3.4/6.3/9-Etapa 5): idempotência
// dupla ((device_id, client_batch_id) devolve o resultado armazenado;
// (tenant_id, client_id) devolve o aceite original), uma transação por
// checklist (aceite parcial — rejeitado não persiste nem aborta irmãos),
// validação de payload_hash JCS/SHA-256 sobre o JSON cru antes de qualquer
// escrita (decisão #15), NCs, bloqueio automático e eventos na mesma tx.

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"kxfleet/api/internal/access"
	"kxfleet/api/internal/ops"
	kxdb "kxfleet/api/internal/platform/db"
	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/events"
	"kxfleet/api/internal/platform/httpx"
)

// IngestSyncBatch — handler strict.
func (h *API) IngestSyncBatch(ctx context.Context, request genapi.IngestSyncBatchRequestObject) (genapi.IngestSyncBatchResponseObject, error) {
	p, ok := httpx.PrincipalFrom(ctx)
	if !ok {
		return genapi.IngestSyncBatch401ApplicationProblemPlusJSONResponse{
			UnauthorizedApplicationProblemPlusJSONResponse: genapi.UnauthorizedApplicationProblemPlusJSONResponse(
				problemOf(ErrForbidden))}, nil
	}
	if !canSubmit(p) {
		return genapi.IngestSyncBatchdefaultApplicationProblemPlusJSONResponse{
			StatusCode: 403, Body: problemOf(ErrForbidden)}, nil
	}
	if request.Body == nil {
		return genapi.IngestSyncBatch400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("body", "corpo obrigatório")))}, nil
	}

	// payload_hash sobre o JSON CRU (decisão #15): divergência em qualquer
	// checklist recusa o batch inteiro com 422, sem persistir nada.
	raw := httpx.RawBodyFrom(ctx)
	if raw == nil {
		return nil, fmt.Errorf("ingest: raw body ausente (middleware RawBodyCache)")
	}
	var rawBatch struct {
		Checklists []map[string]any `json:"checklists"`
	}
	if err := json.Unmarshal(raw, &rawBatch); err != nil {
		return genapi.IngestSyncBatch400ApplicationProblemPlusJSONResponse{
			BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
				problemOf(fieldErr("checklists", "JSON inválido")))}, nil
	}
	if len(rawBatch.Checklists) != len(request.Body.Checklists) {
		return nil, fmt.Errorf("ingest: raw body com %d checklists, decode com %d",
			len(rawBatch.Checklists), len(request.Body.Checklists))
	}
	for i := range rawBatch.Checklists {
		sum, err := PayloadHash(rawBatch.Checklists[i])
		if err != nil {
			return nil, fmt.Errorf("ingest: hash do checklist %d: %w", i, err)
		}
		declared := strings.ToLower(request.Body.Checklists[i].PayloadHash)
		if hex.EncodeToString(sum[:]) != declared {
			prob := problemOf(&HashMismatchError{ClientID: request.Body.Checklists[i].ClientId.String()})
			return genapi.IngestSyncBatchdefaultApplicationProblemPlusJSONResponse{
				StatusCode: 422, Body: prob}, nil
		}
	}

	result, err := h.svc.IngestBatch(ctx, p, request.Body)
	if err != nil {
		var vErr *ValidationError
		if errors.As(err, &vErr) {
			return genapi.IngestSyncBatch400ApplicationProblemPlusJSONResponse{
				BadRequestApplicationProblemPlusJSONResponse: genapi.BadRequestApplicationProblemPlusJSONResponse(
					problemOf(vErr))}, nil
		}
		return nil, fmt.Errorf("handler ingest sync batch: %w", err)
	}
	return genapi.IngestSyncBatch200JSONResponse(*result), nil
}

// IngestBatch processa o lote: replay por (device_id, client_batch_id) e, por
// checklist, transação própria com as validações da Parte 6.3.
func (s *Service) IngestBatch(ctx context.Context, p httpx.Principal, req *genapi.SyncBatchRequest) (*genapi.SyncBatchResult, error) {
	if p.ActiveTenantID == uuid.Nil {
		return nil, fieldErr("tenant", "tenant ativo obrigatório para ingestão")
	}
	tenantID := p.ActiveTenantID

	// device precisa existir e ser do próprio usuário (RLS device_owner)
	err := s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		_, err := q.GetDevice(ctx, req.DeviceId)
		return err
	})
	if isNoRows(err) {
		return nil, fieldErr("device_id", "device não encontrado para este usuário")
	}
	if err != nil {
		return nil, fmt.Errorf("ingest: device: %w", err)
	}

	// replay do batch inteiro: devolve o resultado armazenado verbatim
	var stored []byte
	err = s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		b, err := q.GetSyncBatch(ctx, dbgen.GetSyncBatchParams{DeviceID: req.DeviceId, ClientBatchID: req.ClientBatchId})
		if isNoRows(err) {
			return nil
		}
		if err != nil {
			return err
		}
		stored = b.Result
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("ingest: replay check: %w", err)
	}
	if stored != nil {
		var result genapi.SyncBatchResult
		if err := json.Unmarshal(stored, &result); err != nil {
			return nil, fmt.Errorf("ingest: resultado armazenado ilegível: %w", err)
		}
		return &result, nil
	}

	result := &genapi.SyncBatchResult{Accepted: []genapi.SyncAccepted{}, Rejected: []genapi.SyncRejected{}}
	// Central de controle: UMA leitura da política por requisição. Falha de leitura
	// nunca derruba o checklist: as automações com chave valem desligadas.
	auto := s.automations(ctx, tenantID)
	for i := range req.Checklists {
		cl := &req.Checklists[i]
		accepted, rej, err := s.ingestOne(ctx, p, tenantID, req.DeviceId, cl, auto)
		if err != nil {
			// erro inesperado: rollback daquele checklist (os irmãos já
			// commitados ficam) e 500 geral — sem linha em sync_batches.
			return nil, err
		}
		if rej != nil {
			result.Rejected = append(result.Rejected, *rej)
			continue
		}
		result.Accepted = append(result.Accepted, *accepted)
	}

	// guarda o resultado completo do batch; unique violation = replay
	// concorrente — relê e devolve o armazenado.
	rawResult, err := json.Marshal(result)
	if err != nil {
		return nil, fmt.Errorf("ingest: serializar resultado: %w", err)
	}
	err = s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		_, err := q.InsertSyncBatch(ctx, dbgen.InsertSyncBatchParams{
			TenantID:      tenantID,
			DeviceID:      req.DeviceId,
			ClientBatchID: req.ClientBatchId,
			ItemCount:     int32(len(req.Checklists)),
			Result:        rawResult,
		})
		return err
	})
	if isUniqueViolation(err) {
		var storedResult genapi.SyncBatchResult
		rerr := s.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
			b, err := q.GetSyncBatch(ctx, dbgen.GetSyncBatchParams{DeviceID: req.DeviceId, ClientBatchID: req.ClientBatchId})
			if err != nil {
				return err
			}
			return json.Unmarshal(b.Result, &storedResult)
		})
		if rerr != nil {
			return nil, fmt.Errorf("ingest: reler batch concorrente: %w", rerr)
		}
		return &storedResult, nil
	}
	if err != nil {
		return nil, fmt.Errorf("ingest: gravar sync_batch: %w", err)
	}
	return result, nil
}

// ingestAutomations diz quais automações da ingestão estão ligadas na Central de
// controle (auto.os_por_apontamento, auto.campo_customizado, auto.bloqueio_veiculo).
type ingestAutomations struct {
	osPorApontamento bool
	campoCustomizado bool
	bloqueioVeiculo  bool
}

// automations lê a política do tenant. Sem leitor configurado: tudo ligado (como
// antes da central). Erro de leitura: automações DESLIGADAS naquele lote, erro
// registrado — só o essencial acontece e o checklist é aceito normalmente.
func (s *Service) automations(ctx context.Context, tenantID uuid.UUID) ingestAutomations {
	if s.policy == nil {
		return ingestAutomations{true, true, true}
	}
	pol, err := s.policy.Policy(ctx, tenantID)
	if err != nil {
		slog.ErrorContext(ctx, "ingestão: política ilegível; automações com chave tratadas como desligadas",
			"tenant_id", tenantID.String(), "err", err)
		return ingestAutomations{}
	}
	return ingestAutomations{
		osPorApontamento: pol.Enabled(access.KeyAutoOSApontamento),
		campoCustomizado: pol.Enabled(access.KeyAutoCampoCustom),
		bloqueioVeiculo:  pol.Enabled(access.KeyAutoBloqueio),
	}
}

// ingestOne processa um checklist em transação própria. Devolve accepted OU
// rejected (RejectError de validação); erro inesperado aborta o batch.
func (s *Service) ingestOne(ctx context.Context, p httpx.Principal, tenantID, deviceID uuid.UUID, cl *genapi.SyncChecklist, auto ingestAutomations) (*genapi.SyncAccepted, *genapi.SyncRejected, error) {
	var accepted *genapi.SyncAccepted
	var rejected *genapi.SyncRejected

	err := s.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		var err error
		accepted, rejected, err = s.ingestTx(ctx, tx, q, tenantID,
			ingestWho{UserID: p.UserID, DeviceID: &deviceID}, cl, auto)
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	return accepted, rejected, nil
}

// ingestWho diz QUEM está gravando o checklist. O app grava como usuário+aparelho;
// a resposta por link (formulário por link) grava SEM usuário e SEM aparelho, com a
// origem em metadata.link e as chaves de mídia vindas dos arquivos já enviados.
type ingestWho struct {
	UserID   uuid.UUID // uuid.Nil = sem usuário (resposta por link)
	DeviceID *uuid.UUID
	Link     *ingestLink
}

// ingestLink é o que só a resposta por link traz.
type ingestLink struct {
	// Meta vira metadata.link do checklist (origem, link, quem respondeu).
	Meta map[string]any
	// MediaKeys: sha256 (hex minúsculo) → chave do objeto já enviado pelo link.
	MediaKeys map[string]string
	// RejectedItem é preenchido pela ingestão quando a rejeição se refere a um item identificável.
	RejectedItem string
}

func (w ingestWho) inspector() *uuid.UUID {
	if w.UserID == uuid.Nil {
		return nil
	}
	id := w.UserID
	return &id
}

// ingestTx é o miolo da ingestão de UM checklist, dentro da transação do chamador:
// o app (ingestOne) e a resposta por link usam exatamente a mesma validação, o mesmo
// cálculo e as mesmas automações. rejected != nil: nada foi persistido de forma que
// possa ser confirmado — o chamador que já tenha escrito algo fora daqui deve desfazer.
func (s *Service) ingestTx(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID, who ingestWho, cl *genapi.SyncChecklist, auto ingestAutomations) (accepted *genapi.SyncAccepted, rejected *genapi.SyncRejected, err error) {
	err = func() error {
		// (a) idempotência por (tenant_id, client_id)
		existing, err := q.GetChecklistByClientID(ctx, dbgen.GetChecklistByClientIDParams{
			TenantID: tenantID, ClientID: cl.ClientId})
		if err == nil {
			accepted = &genapi.SyncAccepted{
				ClientId: cl.ClientId, Id: existingID(existing), Result: genapi.ChecklistResult(existing.Result)}
			return nil
		}
		if !isNoRows(err) {
			return fmt.Errorf("ingest: idempotência: %w", err)
		}

		// (b) validações da Parte 6.3
		version, rej, err := s.validateTemplateVersion(ctx, q, cl, who.Link != nil)
		if err != nil || rej != nil {
			rejected = rej
			return err
		}
		vehicles, primary, rej, err := s.validateVehicles(ctx, q, cl)
		if err != nil || rej != nil {
			rejected = rej
			return err
		}
		unitID := primary.UnitID

		cats, err := q.ListNCCategories(ctx, tenantID)
		if err != nil {
			return fmt.Errorf("ingest: nc categories: %w", err)
		}
		catIDs := make(map[string]string, len(cats))
		for _, c := range cats {
			catIDs[c.Code] = c.ID.String()
		}
		compiled, err := CompileSchema(version.Schema, catIDs)
		if err != nil {
			return err
		}
		rules := compiled.Rules
		var photos []genapi.SyncPhoto
		if cl.Photos != nil {
			photos = *cl.Photos
		}
		result, ncPlans, err := ComputeWithSchema(compiled, cl.Items, photos)
		if err != nil {
			var rErr *RejectError
			if errors.As(err, &rErr) {
				noteRejectedItem(who, rErr)
				rejected = &genapi.SyncRejected{ClientId: cl.ClientId, Code: rErr.Code, Message: rErr.Message}
				return nil
			}
			return err
		}

		// mídia por item (SPEC onda 2 §A) e campos de cabeçalho (§B): validados
		// depois do Compute para manter a precedência dos códigos antigos
		reach := make(map[string]bool)
		for _, code := range ReachableForItems(compiled, cl.Items) {
			reach[code] = true
		}
		if rErr := ValidateMedia(compiled, reach, photos); rErr != nil {
			noteRejectedItem(who, rErr)
			rejected = &genapi.SyncRejected{ClientId: cl.ClientId, Code: rErr.Code, Message: rErr.Message}
			return nil
		}
		if rErr := ValidateHeader(compiled.Schema, cl.HeaderValues); rErr != nil {
			rejected = &genapi.SyncRejected{ClientId: cl.ClientId, Code: rErr.Code, Message: rErr.Message}
			return nil
		}
		metadata := []byte("{}")
		metaDoc := map[string]any{}
		if cl.HeaderValues != nil && len(*cl.HeaderValues) > 0 {
			metaDoc["header_values"] = *cl.HeaderValues
		}
		if who.Link != nil {
			metaDoc["origin"] = "link"
			metaDoc["link"] = who.Link.Meta
		}
		if len(metaDoc) > 0 {
			raw, err := json.Marshal(metaDoc)
			if err != nil {
				return fmt.Errorf("ingest: serializar metadata: %w", err)
			}
			metadata = raw
		}

		// categoria vigente do caminho: classifica NCs sem categoria própria e
		// dá a categoria das O.S. automáticas (SPEC §C)
		catRefs := make([]NCCategoryRef, 0, len(cats))
		for _, c := range cats {
			catRefs = append(catRefs, NCCategoryRef{ID: c.ID.String(), Code: c.Code, Label: c.Label})
		}
		currentCats := CurrentCategories(compiled, cl.Items, catRefs)
		ncPlans = ApplyCurrentCategory(ncPlans, currentCats)
		var soPlan *ServiceOrderPlan
		if auto.osPorApontamento { // auto.os_por_apontamento: desligada, a NC abre e a O.S. não
			soPlan = PlanServiceOrder(compiled, cl.Items, currentCats, catRefs)
		}

		// days_since_prev: último checklist do veículo primário, em dias
		// civis no fuso da unidade (decisão #16)
		daysSincePrev, err := s.daysSincePrev(ctx, q, tenantID, unitID, primary.ID, cl.CompletedAt)
		if err != nil {
			return err
		}

		// (c) inserções
		checklistID, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("ingest: uuid: %w", err)
		}
		var signatureKey pgtype.Text
		if cl.Signature != nil {
			key := fmt.Sprintf("t/%s/c/%s/%s.png", tenantID, checklistID, strings.ToLower(cl.Signature.Sha256))
			if who.Link != nil { // link: o arquivo já está no storage, sob a chave do link
				key = who.Link.MediaKeys[strings.ToLower(cl.Signature.Sha256)]
				if key == "" {
					rejected = &genapi.SyncRejected{ClientId: cl.ClientId, Code: "media_not_uploaded",
						Message: "assinatura não foi enviada por este link"}
					return nil
				}
			}
			signatureKey = pgtype.Text{String: key, Valid: true}
		}
		if _, err := q.InsertChecklist(ctx, dbgen.InsertChecklistParams{
			ID:                checklistID,
			TenantID:          tenantID,
			UnitID:            unitID,
			TemplateVersionID: cl.TemplateVersionId,
			InspectorUserID:   who.inspector(),
			DeviceID:          who.DeviceID,
			ClientID:          cl.ClientId,
			Result:            result,
			StartedAt:         pgTS(cl.StartedAt),
			CompletedAt:       pgTS(cl.CompletedAt),
			GeoStartLat:       geoLat(cl.GeoStart),
			GeoStartLng:       geoLng(cl.GeoStart),
			GeoEndLat:         geoLat(cl.GeoEnd),
			GeoEndLng:         geoLng(cl.GeoEnd),
			OdometerKm:        pgInt(cl.OdometerKm),
			SignatureKey:      signatureKey,
			PayloadHash:       mustHashBytes(cl),
			DaysSincePrev:     daysSincePrev,
			Metadata:          metadata,
		}); err != nil {
			return fmt.Errorf("ingest: inserir checklist: %w", err)
		}
		vehicleIDs := make([]string, 0, len(vehicles))
		for _, v := range vehicles {
			if err := q.InsertChecklistVehicle(ctx, dbgen.InsertChecklistVehicleParams{
				ChecklistID: checklistID, CompletedAt: pgTS(cl.CompletedAt),
				VehicleID: v.id, TenantID: tenantID, Role: v.role,
			}); err != nil {
				return fmt.Errorf("ingest: inserir checklist_vehicle: %w", err)
			}
			vehicleIDs = append(vehicleIDs, v.id.String())
		}
		// severidade efetiva por item nok (apontamento crítico eleva para critical)
		ncSeverity := make(map[string]string, len(ncPlans))
		for _, plan := range ncPlans {
			ncSeverity[plan.ItemCode] = plan.Severity
		}
		nokCount := 0
		for _, it := range cl.Items {
			rule := rules[schemaKey(it.SectionCode, it.ItemCode)]
			itemID, err := uuid.NewV7()
			if err != nil {
				return fmt.Errorf("ingest: uuid item: %w", err)
			}
			severity := pgtype.Text{}
			if it.Answer == genapi.Nok {
				nokCount++
				severity = pgtype.Text{String: ncSeverity[it.ItemCode], Valid: true}
			}
			params := dbgen.InsertChecklistItemParams{
				ID: itemID, ChecklistID: checklistID, CompletedAt: pgTS(cl.CompletedAt),
				TenantID: tenantID, SectionCode: it.SectionCode, ItemCode: it.ItemCode,
				Answer: string(it.Answer), ValueNumber: pgNumeric(it.ValueNumber),
				ValueText: pgText(it.ValueText), Severity: severity,
				ValueOptions: []string{},
			}
			if it.ValueOptions != nil && len(*it.ValueOptions) > 0 {
				params.ValueOptions = *it.ValueOptions
			}
			if it.ValueJson != nil {
				raw, err := json.Marshal(*it.ValueJson)
				if err != nil {
					return fmt.Errorf("ingest: serializar value_json: %w", err)
				}
				params.ValueJson = raw
			}
			// Cofre LGPD: item sigiloso com valor → cifra e derruba o claro.
			if plan := planConfidential(rule, it); plan.confidential {
				if s.fieldKey == nil {
					return fmt.Errorf("ingest: cofre LGPD indisponível (FIELD_KEY ausente)")
				}
				enc, sha, err := s.seal(tenantID.String(), checklistID.String(), it.ItemCode, plan)
				if err != nil {
					return fmt.Errorf("ingest: cifrar item sigiloso: %w", err)
				}
				params.Confidential = true
				params.Classification = pgtype.Text{String: plan.classification, Valid: true}
				params.ValueEnc = enc
				params.ValueSha256 = sha
				params.KeyVersion = pgtype.Text{String: s.fieldKeyVersion, Valid: true}
				params.ValueNumber = pgNumeric(nil)
				params.ValueText = pgText(nil)
				params.ValueOptions = []string{}
				params.ValueJson = nil
			}
			if err := q.InsertChecklistItem(ctx, params); err != nil {
				return fmt.Errorf("ingest: inserir item: %w", err)
			}
		}
		for _, ph := range photos {
			shaBytes, err := hex.DecodeString(strings.ToLower(ph.Sha256))
			if err != nil || len(shaBytes) != 32 {
				rejected = &genapi.SyncRejected{ClientId: cl.ClientId, Code: "invalid_photo_sha256",
					Message: "sha256 de foto inválido"}
				return nil
			}
			key := fmt.Sprintf("t/%s/c/%s/%s.%s", tenantID, checklistID,
				strings.ToLower(ph.Sha256), extForContentType(string(ph.ContentType)))
			if who.Link != nil { // link: o arquivo já foi enviado (e conferido) antes da resposta
				key = who.Link.MediaKeys[strings.ToLower(ph.Sha256)]
				if key == "" {
					rejected = &genapi.SyncRejected{ClientId: cl.ClientId, Code: "media_not_uploaded",
						Message: "arquivo não foi enviado por este link"}
					return nil
				}
			}
			if _, err := q.InsertChecklistPhoto(ctx, dbgen.InsertChecklistPhotoParams{
				TenantID: tenantID, ChecklistID: checklistID, CompletedAt: pgTS(cl.CompletedAt),
				ItemCode: pgText(ph.ItemCode), ObjectKey: key, Sha256: shaBytes,
				Bytes: int32(ph.Bytes), ContentType: string(ph.ContentType),
				TakenAt: pgTSOpt(ph.TakenAt),
			}); err != nil {
				return fmt.Errorf("ingest: inserir foto: %w", err)
			}
			if who.Link != nil { // já está no storage: não fica "pendente"
				up, err := q.MarkChecklistPhotoUploaded(ctx, key)
				if err != nil {
					return fmt.Errorf("ingest: marcar foto enviada: %w", err)
				}
				// mesmo evento do confirm do app: os agregados de foto contam igual
				if err := events.Emit(ctx, tx, events.Event{
					TenantID: tenantID, Type: "photo.uploaded",
					AggregateType: "photo", AggregateID: up.ID,
					Payload: map[string]any{"checklist_id": checklistID.String(), "photo_id": up.ID.String()},
				}); err != nil {
					return err
				}
			}
		}

		// NCs dos itens nok (sempre no veículo primário) + evento por NC
		blockItem := ""
		var serviceOrderCodes []string
		ncByItem := map[string]uuid.UUID{} // item → NC aberta por ele (liga o apontamento à NC)
		for _, plan := range ncPlans {
			var catID *uuid.UUID
			if plan.NcCategoryID != "" {
				if id, err := uuid.Parse(plan.NcCategoryID); err == nil {
					catID = &id
				}
			}
			nc, err := q.InsertNonconformity(ctx, dbgen.InsertNonconformityParams{
				TenantID: tenantID, UnitID: unitID, ChecklistID: checklistID,
				CompletedAt: pgTS(cl.CompletedAt), VehicleID: primary.ID,
				ItemCode: plan.ItemCode, NcCategoryID: catID, Severity: plan.Severity,
			})
			if err != nil {
				return fmt.Errorf("ingest: inserir NC: %w", err)
			}
			if err := events.Emit(ctx, tx, events.Event{
				TenantID: tenantID, Type: "nonconformity.opened",
				AggregateType: "nonconformity", AggregateID: nc.ID,
				Payload: map[string]any{
					"checklist_id": checklistID.String(), "vehicle_id": primary.ID.String(),
					"unit_id": unitID, "item_code": plan.ItemCode,
					"nc_category_id": catID, "severity": plan.Severity},
				ActorUserID: who.inspector(),
			}); err != nil {
				return err
			}
			ncByItem[plan.ItemCode] = nc.ID
			if plan.BlocksVehicle && blockItem == "" {
				blockItem = plan.ItemCode
			}
		}
		// O.S. do checklist (SPEC "O.S. de verdade" §4): UMA por checklist, origin app, com um
		// apontamento por apontamento reprovado. Mesma tx do checklist: o reenvio devolve o
		// aceite original no passo (a) e nunca chega aqui, então não duplica O.S. nem apontamento.
		if soPlan != nil {
			code, err := s.insertChecklistServiceOrder(ctx, tx, q, tenantID, who, cl, checklistID, primary, version, soPlan, ncByItem)
			if err != nil {
				return err
			}
			serviceOrderCodes = append(serviceOrderCodes, code)
		}
		if len(serviceOrderCodes) > 0 {
			if err := insertAudit(ctx, q, tenantID, who.UserID, "checklist.service_order_auto",
				"checklist", checklistID,
				map[string]any{"checklist_id": checklistID.String(), "codes": serviceOrderCodes},
				remoteIP(ctx)); err != nil {
				return err
			}
		}

		// gatilho update_custom_field_code (SPEC §5), mesma tx; item confidencial
		// nunca dispara
		if auto.campoCustomizado { // auto.campo_customizado: desligada, não toca odômetro nem campos
			if err := applyCustomFieldTriggers(ctx, q, tenantID, who.UserID, checklistID, primary.ID, rules, cl.Items); err != nil {
				return err
			}
		}

		// bloqueio automático (decisão #8: só active→blocked emite evento)
		if blockItem != "" && auto.bloqueioVeiculo { // auto.bloqueio_veiculo: desligada, a NC abre e o veículo não bloqueia
			blocked, err := q.BlockVehicleIfActive(ctx, primary.ID)
			if err == nil {
				if err := events.Emit(ctx, tx, events.Event{
					TenantID: tenantID, Type: "vehicle.blocked",
					AggregateType: "vehicle", AggregateID: blocked.ID,
					Payload: map[string]any{
						"vehicle_id": blocked.ID.String(), "unit_id": blocked.UnitID,
						"reason": "NC bloqueante no checklist: " + blockItem, "by": uuidOrNil(who.inspector())},
					ActorUserID: who.inspector(),
				}); err != nil {
					return err
				}
				if err := insertAudit(ctx, q, tenantID, who.UserID, "checklist.vehicle_block_auto",
					"vehicle", blocked.ID,
					map[string]any{"status": "blocked", "reason": "NC bloqueante no checklist: " + blockItem,
						"checklist_id": checklistID.String()}, remoteIP(ctx)); err != nil {
					return err
				}
			} else if !isNoRows(err) {
				return fmt.Errorf("ingest: bloquear veículo: %w", err)
			}
		}

		// (d) evento do checklist
		if err := events.Emit(ctx, tx, events.Event{
			TenantID: tenantID, Type: "checklist.submitted",
			AggregateType: "checklist", AggregateID: checklistID,
			Payload: map[string]any{
				"unit_id": unitID, "vehicle_ids": vehicleIDs,
				"inspector_user_id": uuidOrNil(who.inspector()), "result": result,
				"completed_at": cl.CompletedAt.UTC().Format(time.RFC3339Nano),
				"item_count":   len(cl.Items), "nok_count": nokCount,
				"days_since_prev": intPtrVal(daysSincePrev)},
			ActorUserID: who.inspector(),
		}); err != nil {
			return err
		}

		accepted = &genapi.SyncAccepted{ClientId: cl.ClientId, Id: checklistID, Result: genapi.ChecklistResult(result)}
		return nil
	}()
	if err != nil {
		return nil, nil, err
	}
	return accepted, rejected, nil
}

// validateTemplateVersion — a versão precisa existir no tenant e ter sido
// publicada até o started_at (superseded continua aceita — Parte 9/Etapa 5).
func (s *Service) validateTemplateVersion(ctx context.Context, q *dbgen.Queries, cl *genapi.SyncChecklist, pinned bool) (dbgen.ChecklistTemplateVersion, *genapi.SyncRejected, error) {
	version, err := q.GetTemplateVersionByID(ctx, cl.TemplateVersionId)
	if isNoRows(err) {
		return version, &genapi.SyncRejected{ClientId: cl.ClientId, Code: "template_version_not_found",
			Message: "versão de template não encontrada"}, nil
	}
	if err != nil {
		return version, nil, fmt.Errorf("ingest: template version: %w", err)
	}
	// link: a versão foi fixada na abertura (já publicada); o relógio de quem responde não decide
	if !version.PublishedAt.Valid || (!pinned && version.PublishedAt.Time.After(cl.StartedAt)) {
		return version, &genapi.SyncRejected{ClientId: cl.ClientId, Code: "template_version_not_published",
			Message: "versão de template não estava publicada no início da vistoria"}, nil
	}
	return version, nil, nil
}

type vehicleRef struct {
	id   uuid.UUID
	role string
}

// validateVehicles — exatamente um primário, sem duplicados, todos existentes
// no tenant (RLS esconde os de fora → vehicle_not_found).
func (s *Service) validateVehicles(ctx context.Context, q *dbgen.Queries, cl *genapi.SyncChecklist) ([]vehicleRef, *dbgen.Vehicle, *genapi.SyncRejected, error) {
	seen := map[uuid.UUID]bool{}
	var vehicles []vehicleRef
	var primary *dbgen.Vehicle
	for _, v := range cl.Vehicles {
		if seen[v.VehicleId] {
			return nil, nil, &genapi.SyncRejected{ClientId: cl.ClientId, Code: "duplicate_vehicle",
				Message: "veículo repetido na lista"}, nil
		}
		seen[v.VehicleId] = true
		row, err := q.GetVehicle(ctx, v.VehicleId)
		if isNoRows(err) {
			return nil, nil, &genapi.SyncRejected{ClientId: cl.ClientId, Code: "vehicle_not_found",
				Message: "veículo não encontrado: " + v.VehicleId.String()}, nil
		}
		if err != nil {
			return nil, nil, nil, fmt.Errorf("ingest: vehicle: %w", err)
		}
		if v.Role == genapi.VehicleRolePrimary {
			if primary != nil {
				return nil, nil, &genapi.SyncRejected{ClientId: cl.ClientId, Code: "multiple_primary_vehicles",
					Message: "apenas um veículo primary é permitido"}, nil
			}
			vCopy := row
			primary = &vCopy
		}
		vehicles = append(vehicles, vehicleRef{id: row.ID, role: string(v.Role)})
	}
	if primary == nil {
		return nil, nil, &genapi.SyncRejected{ClientId: cl.ClientId, Code: "no_primary_vehicle",
			Message: "um veículo primary é obrigatório"}, nil
	}
	return vehicles, primary, nil, nil
}

// daysSincePrev — dias civis entre o completed_at atual e o último checklist
// do veículo primário, no fuso da unidade (default America/Sao_Paulo), com as
// datas ancoradas em meia-noite UTC para não sofrer com DST (decisão #16).
func (s *Service) daysSincePrev(ctx context.Context, q *dbgen.Queries, tenantID uuid.UUID, unitID *uuid.UUID, vehicleID uuid.UUID, completedAt time.Time) (pgtype.Int4, error) {
	prev, err := q.GetPrevCompletedAt(ctx, dbgen.GetPrevCompletedAtParams{
		TenantID: tenantID, VehicleID: vehicleID, BeforeTs: pgTS(completedAt)})
	if isNoRows(err) {
		return pgtype.Int4{}, nil // primeiro checklist do veículo
	}
	if err != nil {
		return pgtype.Int4{}, fmt.Errorf("ingest: prev checklist: %w", err)
	}
	loc := time.FixedZone("America/Sao_Paulo", -3*3600)
	if unitID != nil {
		unit, err := q.GetUnit(ctx, *unitID)
		if err == nil && unit.Timezone != "" {
			if l, lerr := time.LoadLocation(unit.Timezone); lerr == nil {
				loc = l
			}
		}
	}
	days := int(civilDateUTC(completedAt, loc).Sub(civilDateUTC(prev.Time, loc)).Hours() / 24)
	return pgtype.Int4{Int32: int32(days), Valid: true}, nil
}

// civilDateUTC ancora a data civil do fuso em meia-noite UTC (a diferença em
// horas é sempre múltipla de 24, sem transições de DST no meio).
func civilDateUTC(t time.Time, loc *time.Location) time.Time {
	y, m, d := t.In(loc).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func existingID(c dbgen.Checklist) uuid.UUID { return c.ID }

func geoLat(g *genapi.GeoPoint) pgtype.Float8 {
	if g == nil {
		return pgtype.Float8{}
	}
	return pgtype.Float8{Float64: g.Lat, Valid: true}
}

func geoLng(g *genapi.GeoPoint) pgtype.Float8 {
	if g == nil {
		return pgtype.Float8{}
	}
	return pgtype.Float8{Float64: g.Lng, Valid: true}
}

// mustHashBytes decodifica o payload_hash declarado (já validado contra o
// recomputado no handler) para a coluna bytea.
func mustHashBytes(cl *genapi.SyncChecklist) []byte {
	b, err := hex.DecodeString(strings.ToLower(cl.PayloadHash))
	if err != nil {
		return nil
	}
	return b
}

func intPtrVal(i pgtype.Int4) any {
	if !i.Valid {
		return nil
	}
	return i.Int32
}

// uuidOrNil devolve a string do uuid, ou nil quando não há (resposta por link).
func uuidOrNil(id *uuid.UUID) any {
	if id == nil {
		return nil
	}
	return id.String()
}

// noteRejectedItem repassa ao formulário por link o item da rejeição (o app não vê isso).
func noteRejectedItem(who ingestWho, rErr *RejectError) {
	if who.Link != nil && rErr != nil {
		who.Link.RejectedItem = rErr.ItemCode
	}
}

// insertChecklistServiceOrder abre a O.S. do checklist e grava os apontamentos reprovados
// (nc_id = a NC do item, quando a resposta também abriu NC). Devolve o código da O.S.
func (s *Service) insertChecklistServiceOrder(ctx context.Context, tx pgx.Tx, q *dbgen.Queries, tenantID uuid.UUID,
	who ingestWho, cl *genapi.SyncChecklist, checklistID uuid.UUID, primary *dbgen.Vehicle,
	version dbgen.ChecklistTemplateVersion, plan *ServiceOrderPlan, ncByItem map[string]uuid.UUID) (string, error) {
	templateName, err := q.GetTemplateNameByVersion(ctx, version.ID)
	if err != nil && !isNoRows(err) {
		return "", fmt.Errorf("ingest: nome do formulário: %w", err)
	}
	odometer := int32(0)
	if cl.OdometerKm != nil {
		odometer = int32(*cl.OdometerKm)
	}
	// regra de categoria (configuração de Ordem de Serviço): a categoria vira o nome cadastrado
	// quando bate e nunca recusa (a ingestão é caminho crítico e idempotente)
	so, err := q.InsertAutoServiceOrder(ctx, dbgen.InsertAutoServiceOrderParams{
		TenantID: tenantID, VehicleID: primary.ID, UnitID: primary.UnitID,
		Category: ops.SoftCategoryTx(ctx, tx, plan.Category), Title: serviceOrderTitle(templateName, primary.Plate),
		OdometerKm: odometer, ChecklistID: &checklistID,
	})
	if err != nil {
		return "", fmt.Errorf("ingest: abrir O.S. automática: %w", err)
	}
	for _, ap := range plan.Appointments {
		var ncID *uuid.UUID
		if id, ok := ncByItem[ap.ItemCode]; ok {
			ncID = &id
		}
		if err := q.InsertServiceOrderAppointment(ctx, dbgen.InsertServiceOrderAppointmentParams{
			TenantID: tenantID, ServiceOrderID: so.ID, Name: ap.Name, Description: pgTxt(ap.Description),
			Category: ops.SoftCategoryTx(ctx, tx, ap.Category), Critical: ap.Critical, ChecklistID: &checklistID,
			ChecklistItemCode: pgTxt(ap.ItemCode), NcID: ncID,
		}); err != nil {
			return "", fmt.Errorf("ingest: gravar apontamento da O.S.: %w", err)
		}
	}
	// deixa cada NC de apontamento reprovado ligada à O.S. e "in_progress" na mesma tx,
	// igual ao caminho manual (POST /nonconformities/{id}/work-order)
	for _, ncID := range autoServiceOrderNCIDs(plan.Appointments, ncByItem) {
		if _, err := q.LinkNonconformityWorkOrder(ctx, dbgen.LinkNonconformityWorkOrderParams{
			ID: ncID, WorkOrderID: &so.ID,
		}); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			// sem linha = a NC já foi ligada a outra O.S. (ou já não está aberta): nada a fazer, e o
			// envio do checklist não pode falhar por isso
			return "", fmt.Errorf("ingest: vincular NC à O.S. automática: %w", err)
		}
	}
	if err := q.InsertServiceOrderHistory(ctx, dbgen.InsertServiceOrderHistoryParams{
		TenantID: tenantID, ServiceOrderID: so.ID, Kind: "created", ToValue: pgTxt("open"),
		Detail: pgTxt("Aberta a partir de um checklist"), ActorUserID: who.inspector(),
	}); err != nil {
		return "", fmt.Errorf("ingest: histórico da O.S.: %w", err)
	}
	ops.ApplyCategoryRuleSafeTx(ctx, tx, kxdb.Scope{TenantID: tenantID, UserID: who.UserID}, so.ID.String())
	// mesmo evento da O.S. aberta pela não conformidade: a ficha do ativo, as notificações e
	// os robôs passam a enxergar também a O.S. que nasceu do aplicativo
	if err := events.Emit(ctx, tx, events.Event{
		TenantID: tenantID, Type: "work_order.created",
		AggregateType: "work_order", AggregateID: so.ID,
		Payload: map[string]any{
			"work_order_id": so.ID.String(), "vehicle_id": primary.ID.String(),
			"checklist_id": checklistID.String(), "origin": "app", "by": uuidOrNil(who.inspector())},
		ActorUserID: who.inspector(),
	}); err != nil {
		return "", err
	}
	return so.Code, nil
}
