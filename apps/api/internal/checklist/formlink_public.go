package checklist

// formlink_public.go — formulário por link, lado do TERCEIRO (rotas públicas, sem
// sessão; tudo por token). Abrir, pedir/validar código por e-mail, presign de mídia e
// enviar. O envio passa pelo MESMO miolo da ingestão do app (ingestTx): mesma validação,
// mesmo cálculo e mesmas automações, na mesma transação que marca o link respondido.
//
// Como a requisição é anônima, o tenant só é conhecido depois de resolver o token (pool
// worker, por hash). Resolvido, TUDO roda no escopo RLS daquele tenant.

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/brandlogo"
	"kxfleet/api/internal/platform/s3"
)

// ---- erros públicos -------------------------------------------------------------

func errLinkUnavailable() *linkErr {
	return &linkErr{status: 404, code: "link_unavailable", title: "Link indisponível",
		detail: "Este link não está disponível."}
}

func errLinkState(situation string) *linkErr {
	switch situation {
	case OpenAnswered:
		return &linkErr{status: 409, code: "already_answered", title: "Já respondido",
			detail: "Este link já foi respondido."}
	case OpenExpired:
		return &linkErr{status: 410, code: "link_expired", title: "Link expirado",
			detail: "Este link expirou. Peça um novo link à empresa."}
	case OpenCancelled:
		return &linkErr{status: 410, code: "link_cancelled", title: "Link cancelado",
			detail: "Este link foi cancelado pela empresa."}
	}
	return errLinkUnavailable()
}

var (
	errReceiptRequired = &linkErr{status: 401, code: "receipt_required", title: "Código necessário",
		detail: "Confirme o código enviado por e-mail para continuar."}
	errInvalidCode = &linkErr{status: 400, code: "invalid_code", title: "Código inválido",
		detail: "Código inválido ou expirado."}
	errNotOpened = &linkErr{status: 409, code: "link_not_opened", title: "Link não aberto",
		detail: "Abra o link antes de enviar arquivos ou respostas."}
)

// ---- resolução do token ---------------------------------------------------------

type linkRef struct {
	ID       uuid.UUID
	TenantID uuid.UUID
}

// resolve acha o link pelo hash do token (pool worker: o tenant ainda é desconhecido).
// ok=false para token malformado, desconhecido ou de outra empresa — sem distinção.
func (f *FormLinkAPI) resolve(ctx context.Context, token string) (linkRef, bool, error) {
	if !ValidTokenShape(token) {
		return linkRef{}, false, nil
	}
	var ref linkRef
	err := f.svc.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		row, err := dbgen.New(tx).ResolveFormLinkByHash(ctx, HashLinkToken(token))
		if err != nil {
			return err
		}
		ref = linkRef{ID: row.ID, TenantID: row.TenantID}
		return nil
	})
	if isNoRows(err) {
		return linkRef{}, false, nil
	}
	if err != nil {
		return linkRef{}, false, fmt.Errorf("formlink: resolver token: %w", err)
	}
	return ref, true, nil
}

// receiptOK: o comprovante apresentado casa com o da linha (tempo constante) e não venceu.
// O hash vive na PRÓPRIA linha do link, então comprovante de outro link nunca casa.
func (f *FormLinkAPI) receiptOK(l dbgen.FormLink, receipt string) bool {
	if !l.RequireEmailCode {
		return true
	}
	if receipt == "" || len(l.ReceiptHash) == 0 {
		return false
	}
	if !ReceiptStillValid(f.now(), timePtr(l.ReceiptExpiresAt)) {
		return false
	}
	return ConstantTimeEqual(HashLinkToken(receipt), l.ReceiptHash)
}

// replayReceiptOK: no reenvio de um link já respondido o comprovante em uso já foi consumido;
// vale o que ficou guardado ao responder (answer_receipt_hash), com a mesma validade curta.
func (f *FormLinkAPI) replayReceiptOK(l dbgen.FormLink, receipt string) bool {
	if !l.RequireEmailCode {
		return true
	}
	if receipt == "" || len(l.AnswerReceiptHash) == 0 {
		return false
	}
	if !ReceiptStillValid(f.now(), timePtr(l.AnswerReceiptExpiresAt)) {
		return false
	}
	return ConstantTimeEqual(HashLinkToken(receipt), l.AnswerReceiptHash)
}

func linkFactsOf(l dbgen.FormLink) linkFacts {
	return linkFacts{ExpiresAt: l.ExpiresAt.Time, CancelledAt: timePtr(l.CancelledAt), AnsweredAt: timePtr(l.AnsweredAt)}
}

// ---- ABRIR ----------------------------------------------------------------------

// OpenResult é a resposta de GET /public/forms/{token}.
type OpenResult struct {
	Situation        string          `json:"situation"`
	Message          string          `json:"message"`
	ExpiresAt        *time.Time      `json:"expires_at,omitempty"`
	RequireEmailCode *bool           `json:"require_email_code,omitempty"`
	RecipientHint    string          `json:"recipient_hint,omitempty"` // e-mail mascarado (code_required)
	Company          *OpenCompany    `json:"company,omitempty"`
	Form             *OpenForm       `json:"form,omitempty"`
	Asset            *OpenAsset      `json:"asset,omitempty"`
	HeaderFields     json.RawMessage `json:"header_fields,omitempty"`
	Limits           *OpenLimits     `json:"limits,omitempty"`
}

// OpenCompany: nome e a marca que o tenant já configurou (sem CNPJ, sem slug, sem id).
type OpenCompany struct {
	Name            string  `json:"name"`
	LogoURL         *string `json:"logo_url,omitempty"`
	PrimaryOklch    *string `json:"primary_oklch,omitempty"`
	PrimaryDarkOklc *string `json:"primary_dark_oklch,omitempty"`
}

// OpenForm: o schema é o da versão PUBLICADA fixada no link, byte a byte como o app recebe.
type OpenForm struct {
	Name      string          `json:"name"`
	VersionID uuid.UUID       `json:"version_id"`
	Version   int             `json:"version"`
	Schema    json.RawMessage `json:"schema"`
}

// OpenAsset: placa e descrição do ativo do link.
type OpenAsset struct {
	Plate       string `json:"plate"`
	Description string `json:"description"`
}

// OpenLimits: o que a tela pública precisa saber antes de montar upload e envio.
type OpenLimits struct {
	MaxFiles       int `json:"max_files"`
	MaxImageBytes  int `json:"max_image_bytes"`
	MaxDocBytes    int `json:"max_document_bytes"`
	MaxVideoBytes  int `json:"max_video_bytes"`
	MaxItems       int `json:"max_items"`
	MaxSubmitBytes int `json:"max_submit_bytes"`
}

var openMessages = map[string]string{
	OpenAnswered:    "Este link já foi respondido. Obrigado!",
	OpenExpired:     "Este link expirou. Peça um novo link à empresa.",
	OpenCancelled:   "Este link foi cancelado pela empresa.",
	OpenDisabled:    "Os links externos desta empresa estão desligados no momento.",
	OpenUnavailable: "Este link não está disponível.",
	OpenReady:       "Pronto para preencher.",
	OpenCodeRequired: "Enviamos um código de 6 dígitos para o e-mail do destinatário. " +
		"Peça o envio e informe o código para continuar.",
}

func shortOpen(situation string) *OpenResult {
	return &OpenResult{Situation: situation, Message: openMessages[situation]}
}

// Open devolve a situação e, quando pronto, o necessário para preencher. A primeira
// abertura pronta fixa a versão publicada naquele instante e audita "form_link.first_open".
func (f *FormLinkAPI) Open(ctx context.Context, token, receipt string) (*OpenResult, error) {
	ref, ok, err := f.resolve(ctx, token)
	if err != nil {
		return nil, err
	}
	if !ok {
		return shortOpen(OpenUnavailable), nil
	}
	if err := f.requireEnabled(ctx, ref.TenantID); err != nil {
		var le *linkErr
		if errors.As(err, &le) && le == errModuleDisabled {
			return shortOpen(OpenDisabled), nil
		}
		return nil, err
	}
	var out *OpenResult
	err = f.tenantTx(ctx, ref.TenantID, func(tx pgx.Tx, q *dbgen.Queries) error {
		l, err := q.GetFormLink(ctx, ref.ID)
		if err != nil {
			return fmt.Errorf("formlink: ler: %w", err)
		}
		tpl, err := q.GetTemplate(ctx, l.TemplateID)
		if err != nil {
			return fmt.Errorf("formlink: formulário: %w", err)
		}
		sit := OpenSituation(f.now(), linkFactsOf(l), tpl.Status == "active")
		if sit != OpenReady {
			out = shortOpen(sit)
			return nil
		}
		if l.RequireEmailCode && !f.receiptOK(l, receipt) {
			out = shortOpen(OpenCodeRequired)
			if l.RecipientEmail.Valid {
				out.RecipientHint = MaskEmail(l.RecipientEmail.String)
			}
			return nil
		}

		// versão: a fixada na primeira abertura; na primeira, a publicada agora
		var version dbgen.ChecklistTemplateVersion
		if l.TemplateVersionID != nil {
			version, err = q.GetTemplateVersionByID(ctx, *l.TemplateVersionID)
		} else {
			version, err = q.GetTemplatePublished(ctx, l.TemplateID)
			if isNoRows(err) { // formulário sem versão publicada: não há o que preencher
				out = shortOpen(OpenCancelled)
				return nil
			}
			if err == nil {
				vid := version.ID
				if _, merr := q.MarkFormLinkOpened(ctx, dbgen.MarkFormLinkOpenedParams{ID: l.ID, TemplateVersionID: &vid}); merr == nil {
					if aerr := insertAudit(ctx, q, l.TenantID, uuid.Nil, "form_link.first_open", "form_link", l.ID,
						map[string]any{"version_id": version.ID.String(), "token_last4": l.TokenLast4}, remoteIP(ctx)); aerr != nil {
						return aerr
					}
				} else if isNoRows(merr) { // outra abertura venceu a corrida: vale a versão dela
					l2, gerr := q.GetFormLink(ctx, l.ID)
					if gerr != nil || l2.TemplateVersionID == nil {
						return fmt.Errorf("formlink: reler versão fixada: %v", gerr)
					}
					version, err = q.GetTemplateVersionByID(ctx, *l2.TemplateVersionID)
				} else {
					return fmt.Errorf("formlink: fixar versão: %w", merr)
				}
			}
		}
		if err != nil {
			return fmt.Errorf("formlink: versão: %w", err)
		}

		tenant, err := q.GetTenant(ctx, l.TenantID)
		if err != nil {
			return fmt.Errorf("formlink: empresa: %w", err)
		}
		res := shortOpen(OpenReady)
		exp := l.ExpiresAt.Time
		res.ExpiresAt = &exp
		req := l.RequireEmailCode
		res.RequireEmailCode = &req
		res.Company = &OpenCompany{Name: tenant.Name}
		if b := mapBrandingRaw(tenant.Branding); b != nil {
			res.Company.LogoURL, res.Company.PrimaryOklch, res.Company.PrimaryDarkOklc = b.LogoUrl, b.PrimaryOklch, b.PrimaryDarkOklch
			// logo no bucket privado: entrega um endereço assinado de leitura (platform/brandlogo)
			if f.svc.s3 != nil {
				res.Company.LogoURL = brandlogo.SignURL(ctx, f.svc.s3, tenant.ID, b.LogoUrl)
			}
			if b.Name != nil && *b.Name != "" {
				res.Company.Name = *b.Name
			}
		}
		res.Form = &OpenForm{Name: tpl.Name, VersionID: version.ID, Version: int(version.Version), Schema: version.Schema}
		var schema genapi.TemplateSchema
		if json.Unmarshal(version.Schema, &schema) == nil && schema.Settings != nil && schema.Settings.HeaderFields != nil {
			if raw, merr := json.Marshal(*schema.Settings.HeaderFields); merr == nil {
				res.HeaderFields = raw
			}
		}
		if res.HeaderFields == nil {
			res.HeaderFields = json.RawMessage("[]")
		}
		if l.VehicleID != nil {
			veh, verr := q.GetVehicle(ctx, *l.VehicleID)
			if verr == nil {
				desc := strings.TrimSpace(textOr(veh.Brand) + " " + textOr(veh.Model))
				res.Asset = &OpenAsset{Plate: veh.Plate, Description: desc}
			} else if !isNoRows(verr) {
				return fmt.Errorf("formlink: ativo: %w", verr)
			}
		}
		res.Limits = &OpenLimits{MaxFiles: formLinkMaxUploads, MaxImageBytes: maxImageBytes, MaxDocBytes: maxPDFBytes,
			MaxVideoBytes: maxVideoBytes, MaxItems: formLinkMaxItems, MaxSubmitBytes: formLinkMaxSubmitRaw}
		out = res
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

func textOr(t pgtype.Text) string {
	if t.Valid {
		return t.String
	}
	return ""
}

// ---- CÓDIGO POR E-MAIL ----------------------------------------------------------

// RequestCode envia o código ao e-mail do destinatário. A resposta do chamador é
// SEMPRE a mesma (exista ou não o link, exija ou não código): nada é revelado.
// Link inexistente, vencido, cancelado, respondido ou sem código → não envia, em silêncio.
func (f *FormLinkAPI) RequestCode(ctx context.Context, token string) error {
	ref, ok, err := f.resolve(ctx, token)
	if err != nil || !ok {
		return err
	}
	if f.requireEnabled(ctx, ref.TenantID) != nil {
		return nil
	}
	if f.cfg.Mailer == nil {
		return &linkErr{status: 503, code: "email_unavailable", title: "Serviço indisponível",
			detail: "O envio de e-mail não está configurado."}
	}
	return f.tenantTx(ctx, ref.TenantID, func(tx pgx.Tx, q *dbgen.Queries) error {
		l, err := q.GetFormLinkForUpdate(ctx, ref.ID)
		if err != nil {
			return fmt.Errorf("formlink: ler: %w", err)
		}
		tpl, err := q.GetTemplate(ctx, l.TemplateID)
		if err != nil {
			return fmt.Errorf("formlink: formulário: %w", err)
		}
		if !l.RequireEmailCode || !l.RecipientEmail.Valid ||
			OpenSituation(f.now(), linkFactsOf(l), tpl.Status == "active") != OpenReady {
			return nil
		}
		code, err := NewEmailCode()
		if err != nil {
			return err
		}
		if err := q.SetFormLinkCode(ctx, dbgen.SetFormLinkCodeParams{
			ID: l.ID, CodeHash: HashEmailCode(f.svc.fieldKey, l.ID.String(), code),
			CodeExpiresAt: pgTS(f.now().Add(formLinkCodeTTL)),
		}); err != nil {
			return fmt.Errorf("formlink: gravar código: %w", err)
		}
		tenant, err := q.GetTenant(ctx, l.TenantID)
		if err != nil {
			return fmt.Errorf("formlink: empresa: %w", err)
		}
		subject := "Seu código de acesso: " + code
		body := fmt.Sprintf("<p>Você recebeu um formulário de <strong>%s</strong> para preencher.</p>"+
			"<p>Seu código de acesso é <strong style=\"font-size:20px;letter-spacing:3px\">%s</strong>.</p>"+
			"<p>Ele vale por %d minutos. Se você não esperava este e-mail, ignore-o.</p>",
			htmlEscape(tenant.Name), code, int(formLinkCodeTTL/time.Minute))
		return f.cfg.Mailer.EnqueueExternalEmail(ctx, tx, l.TenantID, l.RecipientEmail.String, subject, body, true)
	})
}

func htmlEscape(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;", "\"", "&quot;", "'", "&#39;").Replace(s)
}

// VerifyResult é a resposta de POST /code/verify.
type VerifyResult struct {
	Receipt          string    `json:"receipt"`
	ReceiptExpiresAt time.Time `json:"receipt_expires_at"`
}

// attemptKey identifica o contador de erros: o HASH do token apresentado, exista ele ou
// não — link real e inventado se comportam igual (mesmo bloqueio, mesma resposta).
func attemptKey(token string) string {
	return "formlink-code:" + hex.EncodeToString(HashLinkToken(token))
}

// VerifyCode confere o código (6 dígitos, validade curta, tempo constante, até 5 erros por
// 15 min com bloqueio) e, certo, emite o comprovante de curta duração amarrado a este link.
func (f *FormLinkAPI) VerifyCode(ctx context.Context, token, code string) (*VerifyResult, error) {
	if f.cfg.Attempts == nil {
		return nil, &linkErr{status: 503, code: "verification_unavailable", title: "Serviço indisponível",
			detail: "A verificação de código está indisponível."}
	}
	key := attemptKey(token)
	if blocked, wait, err := f.cfg.Attempts.Blocked(ctx, key); err != nil {
		return nil, &linkErr{status: 503, code: "verification_unavailable", title: "Serviço indisponível",
			detail: "A verificação de código está indisponível."}
	} else if blocked {
		return nil, &linkErr{status: 429, code: "too_many_attempts", title: "Muitas tentativas",
			detail: "Muitas tentativas erradas. Aguarde antes de tentar de novo.", retryAfter: wait}
	}
	fail := func() (*VerifyResult, error) {
		if err := f.cfg.Attempts.RegisterFail(ctx, key); err != nil {
			return nil, &linkErr{status: 503, code: "verification_unavailable", title: "Serviço indisponível",
				detail: "A verificação de código está indisponível."}
		}
		return nil, errInvalidCode
	}
	if !ValidCodeShape(code) {
		return nil, &ValidationError{Fields: []genapi.FieldError{{Field: "code", Message: "o código tem 6 dígitos"}}}
	}
	ref, ok, err := f.resolve(ctx, token)
	if err != nil {
		return nil, err
	}
	if !ok {
		return fail()
	}
	if err := f.requireEnabled(ctx, ref.TenantID); err != nil {
		return nil, err
	}
	var res *VerifyResult
	var wrong bool
	err = f.tenantTx(ctx, ref.TenantID, func(tx pgx.Tx, q *dbgen.Queries) error {
		l, err := q.GetFormLinkForUpdate(ctx, ref.ID)
		if err != nil {
			return fmt.Errorf("formlink: ler: %w", err)
		}
		tpl, err := q.GetTemplate(ctx, l.TemplateID)
		if err != nil {
			return fmt.Errorf("formlink: formulário: %w", err)
		}
		if sit := OpenSituation(f.now(), linkFactsOf(l), tpl.Status == "active"); sit != OpenReady {
			return errLinkState(sit)
		}
		if !l.RequireEmailCode {
			return &linkErr{status: 400, code: "code_not_required", title: "Requisição inválida",
				detail: "Este link não exige código."}
		}
		want := HashEmailCode(f.svc.fieldKey, l.ID.String(), code)
		if !CodeStillValid(f.now(), timePtr(l.CodeExpiresAt)) || !ConstantTimeEqual(want, l.CodeHash) {
			wrong = true
			return nil
		}
		receipt, rhash, err := NewReceipt()
		if err != nil {
			return err
		}
		exp := f.now().Add(formLinkReceiptTTL)
		if err := q.SetFormLinkReceipt(ctx, dbgen.SetFormLinkReceiptParams{
			ID: l.ID, ReceiptHash: rhash, ReceiptExpiresAt: pgTS(exp)}); err != nil {
			return fmt.Errorf("formlink: gravar comprovante: %w", err)
		}
		res = &VerifyResult{Receipt: receipt, ReceiptExpiresAt: exp}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if wrong {
		return fail()
	}
	_ = f.cfg.Attempts.Reset(ctx, key)
	return res, nil
}

// ---- MÍDIA ----------------------------------------------------------------------

// PresignFile é um arquivo a enviar. Purpose "signature" = assinatura final (image/png).
type PresignFile struct {
	Sha256      string                  `json:"sha256"`
	Bytes       int                     `json:"bytes"`
	ContentType genapi.PhotoContentType `json:"content_type"`
	ItemCode    *string                 `json:"item_code"`
	Purpose     string                  `json:"purpose"`
}

// PresignBody é o corpo de POST /media/presign.
type PresignBody struct {
	Files []PresignFile `json:"files"`
}

// PresignedFile é o upload assinado de um arquivo.
type PresignedFile struct {
	Sha256    string            `json:"sha256"`
	ObjectKey string            `json:"object_key"`
	UploadURL string            `json:"upload_url"`
	Headers   map[string]string `json:"headers"`
	ExpiresAt time.Time         `json:"expires_at"`
}

// linkContext carrega o que as rotas autenticadas por link precisam: o link já travado
// e validado (aberto, dentro da validade, com comprovante quando exigido).
type linkContext struct {
	link    dbgen.FormLink
	version dbgen.ChecklistTemplateVersion
}

// loadActiveLink valida estado + comprovante + versão fixada. lock: FOR UPDATE.
func (f *FormLinkAPI) loadActiveLink(ctx context.Context, q *dbgen.Queries, id uuid.UUID, receipt string, lock bool) (*linkContext, error) {
	var l dbgen.FormLink
	var err error
	if lock {
		l, err = q.GetFormLinkForUpdate(ctx, id)
	} else {
		l, err = q.GetFormLink(ctx, id)
	}
	if err != nil {
		return nil, fmt.Errorf("formlink: ler: %w", err)
	}
	tpl, err := q.GetTemplate(ctx, l.TemplateID)
	if err != nil {
		return nil, fmt.Errorf("formlink: formulário: %w", err)
	}
	if sit := OpenSituation(f.now(), linkFactsOf(l), tpl.Status == "active"); sit != OpenReady {
		return &linkContext{link: l}, errLinkState(sit)
	}
	if !f.receiptOK(l, receipt) {
		return nil, errReceiptRequired
	}
	if l.TemplateVersionID == nil {
		return nil, errNotOpened
	}
	version, err := q.GetTemplateVersionByID(ctx, *l.TemplateVersionID)
	if err != nil {
		return nil, fmt.Errorf("formlink: versão fixada: %w", err)
	}
	return &linkContext{link: l, version: version}, nil
}

// PresignMedia assina o upload de cada arquivo com as MESMAS regras da ingestão normal
// (tipo por tipo de item, foto/assinatura 2 MiB, documento 15 MiB, vídeo 50 MiB, png só em
// assinatura), limita o total por link e isola a chave por empresa e por link.
func (f *FormLinkAPI) PresignMedia(ctx context.Context, token, receipt string, body PresignBody) ([]PresignedFile, error) {
	ref, ok, err := f.resolve(ctx, token)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, errLinkUnavailable()
	}
	if err := f.requireEnabled(ctx, ref.TenantID); err != nil {
		return nil, err
	}
	if f.svc.s3 == nil {
		return nil, &linkErr{status: 503, code: "storage_unavailable", title: "Serviço indisponível",
			detail: "O armazenamento de arquivos não está disponível."}
	}
	if len(body.Files) == 0 || len(body.Files) > 10 {
		return nil, fieldErr("files", "informe de 1 a 10 arquivos por chamada")
	}
	out := make([]PresignedFile, 0, len(body.Files))
	err = f.tenantTx(ctx, ref.TenantID, func(tx pgx.Tx, q *dbgen.Queries) error {
		lc, err := f.loadActiveLink(ctx, q, ref.ID, receipt, true)
		if err != nil {
			return err
		}
		compiled, err := CompileSchema(lc.version.Schema, map[string]string{})
		if err != nil {
			return err
		}
		existing, err := q.ListFormLinkUploads(ctx, ref.ID)
		if err != nil {
			return fmt.Errorf("formlink: listar arquivos: %w", err)
		}
		known := make(map[string]bool, len(existing))
		for _, u := range existing {
			known[hex.EncodeToString(u.Sha256)] = true
		}
		total := len(existing)
		for i, file := range body.Files {
			field := fmt.Sprintf("files[%d]", i)
			sha := strings.ToLower(file.Sha256)
			raw, derr := hex.DecodeString(sha)
			if derr != nil || len(raw) != 32 {
				return fieldErr(field+".sha256", "sha256 inválido")
			}
			if file.Purpose == "signature" {
				if file.ContentType != genapi.PhotoContentTypeImagepng || file.Bytes <= 0 || file.Bytes > maxImageBytes {
					return fieldErr(field, "assinatura aceita image/png de até 2 MiB")
				}
				file.ItemCode = nil
			} else {
				photo := genapi.SyncPhoto{ContentType: file.ContentType, Bytes: file.Bytes, ItemCode: file.ItemCode}
				if rej := ValidateMedia(compiled, nil, []genapi.SyncPhoto{photo}); rej != nil {
					return fieldErr(field, rej.Message)
				}
			}
			if !known[sha] {
				if total >= formLinkMaxUploads {
					return &linkErr{status: 422, code: "too_many_files", title: "Limite de arquivos",
						detail: fmt.Sprintf("Cada link aceita até %d arquivos.", formLinkMaxUploads)}
				}
				total++
				known[sha] = true
			}
			ext := extForContentType(string(file.ContentType))
			key := fmt.Sprintf("t/%s/l/%s/%s.%s", lc.link.TenantID, lc.link.ID, sha, ext)
			item := pgtype.Text{}
			if file.ItemCode != nil && *file.ItemCode != "" {
				item = pgtype.Text{String: *file.ItemCode, Valid: true}
			}
			row, err := q.InsertFormLinkUpload(ctx, dbgen.InsertFormLinkUploadParams{
				TenantID: lc.link.TenantID, LinkID: lc.link.ID, ObjectKey: key, Sha256: raw,
				Bytes: int32(file.Bytes), ContentType: string(file.ContentType), ItemCode: item})
			if err != nil {
				return fmt.Errorf("formlink: registrar arquivo: %w", err)
			}
			// o mesmo sha já enviado com outro tipo/tamanho não é reaproveitado em silêncio
			if int(row.Bytes) != file.Bytes || row.ContentType != string(file.ContentType) {
				return fieldErr(field, "este arquivo (sha256) já foi registrado neste link com outro tipo ou tamanho")
			}
			put, err := f.svc.s3.PresignPut(ctx, row.ObjectKey, string(file.ContentType), int64(file.Bytes))
			if err != nil {
				return fmt.Errorf("formlink: presign: %w", err)
			}
			out = append(out, PresignedFile{Sha256: sha, ObjectKey: row.ObjectKey, UploadURL: put.UploadURL,
				Headers: put.Headers, ExpiresAt: put.ExpiresAt})
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// ---- ENVIAR ---------------------------------------------------------------------

// Responder são os dados de quem respondeu (nome obrigatório).
type Responder struct {
	Name  string `json:"name"`
	Email string `json:"email"`
	Phone string `json:"phone"`
}

// SubmitBody é o corpo de POST /submit: o mesmo formato de item/foto/cabeçalho do app,
// mais quem respondeu. started_at/completed_at são o que o navegador mediu; o servidor
// guarda como informado e grava o instante dele (ver docs).
type SubmitBody struct {
	ClientID     uuid.UUID             `json:"client_id"`
	VersionID    *uuid.UUID            `json:"version_id"`
	Responder    Responder             `json:"responder"`
	StartedAt    *time.Time            `json:"started_at"`
	CompletedAt  *time.Time            `json:"completed_at"`
	Items        []genapi.SyncItem     `json:"items"`
	Photos       *[]genapi.SyncPhoto   `json:"photos"`
	HeaderValues *map[string]string    `json:"header_values"`
	Signature    *genapi.SyncSignature `json:"signature"`
	OdometerKm   *int                  `json:"odometer_km"`
}

// SubmitResult é a resposta de POST /submit.
type SubmitResult struct {
	Accepted   bool      `json:"accepted"`
	Replay     bool      `json:"replay"`
	Result     string    `json:"result"`
	Protocol   uuid.UUID `json:"protocol"`
	AnsweredAt time.Time `json:"answered_at"`
}

// errSubmitRejected leva a rejeição de validação (mesmos códigos da ingestão) ao HTTP e
// desfaz a transação inteira.
type errSubmitRejected struct{ code, message string }

func (e *errSubmitRejected) Error() string { return e.code + ": " + e.message }

// errItemRejected é a rejeição que se refere a uma pergunta identificável (errors[] ganha item_code).
type errItemRejected struct {
	*errSubmitRejected
	item string
}

func (e *errItemRejected) Unwrap() error { return e.errSubmitRejected }

// ValidResponderPhone valida um telefone brasileiro não vazio: 10 ou 11 dígitos com DDD,
// aceitando parênteses no DDD, espaço, hífen e o prefixo +55.
func ValidResponderPhone(raw string) bool {
	s := strings.TrimSpace(raw)
	if s == "" || len([]rune(s)) > formLinkMaxPhoneLen {
		return false
	}
	if strings.HasPrefix(s, "+") {
		if !strings.HasPrefix(s, "+55") {
			return false
		}
		s = strings.TrimPrefix(s[3:], "-")
		s = strings.TrimSpace(s)
	}
	if s == "" || strings.HasPrefix(s, "-") || strings.HasSuffix(s, "-") || strings.Contains(s, "--") {
		return false
	}
	openCount, closeCount := 0, 0
	digits := make([]byte, 0, 11)
	for _, r := range s {
		switch {
		case r >= '0' && r <= '9':
			digits = append(digits, byte(r))
		case r == ' ' || r == '-':
		case r == '(':
			openCount++
		case r == ')':
			closeCount++
		default:
			return false
		}
	}
	if openCount != closeCount || openCount > 1 {
		return false
	}
	if openCount == 1 {
		if !strings.HasPrefix(s, "(") {
			return false
		}
		closeIdx := strings.IndexByte(s, ')')
		inside := strings.TrimSpace(s[1:closeIdx])
		if len(inside) != 2 || inside[0] < '1' || inside[0] > '9' || inside[1] < '1' || inside[1] > '9' {
			return false
		}
	}
	if len(digits) != 10 && len(digits) != 11 {
		return false
	}
	if digits[0] < '1' || digits[0] > '9' || digits[1] < '1' || digits[1] > '9' {
		return false
	}
	if len(digits) == 11 {
		return digits[2] == '9'
	}
	return digits[2] >= '1' && digits[2] <= '9'
}

// ValidateSubmitBody confere o que não depende do banco (pura): tamanhos e quem respondeu.
func ValidateSubmitBody(b *SubmitBody) error {
	var errs []genapi.FieldError
	add := func(f, m string) { errs = append(errs, genapi.FieldError{Field: f, Message: m}) }
	if b.ClientID == uuid.Nil {
		add("client_id", "client_id obrigatório (uuid gerado pela tela, igual em reenvios)")
	}
	b.Responder.Name = strings.TrimSpace(b.Responder.Name)
	b.Responder.Email = strings.TrimSpace(b.Responder.Email)
	b.Responder.Phone = strings.TrimSpace(b.Responder.Phone)
	if b.Responder.Name == "" || len([]rune(b.Responder.Name)) > formLinkMaxNameLen {
		add("responder.name", fmt.Sprintf("nome obrigatório (até %d caracteres)", formLinkMaxNameLen))
	}
	if b.Responder.Email != "" {
		if e, err := NormalizeRecipientEmail(b.Responder.Email); err != nil {
			add("responder.email", "e-mail inválido")
		} else {
			b.Responder.Email = e
		}
	}
	if b.Responder.Phone != "" && !ValidResponderPhone(b.Responder.Phone) {
		add("responder.phone", "Informe um telefone com DDD, por exemplo (11) 91234-5678.")
	}
	if len(b.Items) > formLinkMaxItems {
		add("items", fmt.Sprintf("informe no máximo %d itens", formLinkMaxItems))
	} else if !submitHasContent(b) {
		// grade vazia é válida (só mídia ou só cabeçalho), mas envio totalmente vazio não
		add("items", "Responda pelo menos uma pergunta antes de enviar.")
	}
	if b.Photos != nil && len(*b.Photos) > formLinkMaxUploads {
		add("photos", fmt.Sprintf("no máximo %d arquivos", formLinkMaxUploads))
	}
	if b.HeaderValues != nil && len(*b.HeaderValues) > formLinkMaxHeader {
		add("header_values", fmt.Sprintf("no máximo %d campos de cabeçalho", formLinkMaxHeader))
	}
	if b.StartedAt != nil && b.CompletedAt != nil && b.CompletedAt.Before(*b.StartedAt) {
		add("completed_at", "o fim do preenchimento não pode ser anterior ao início")
	}
	if len(errs) > 0 {
		return &ValidationError{Fields: errs}
	}
	return nil
}

// Submit recebe a resposta. Uma resposta por link: segunda tentativa recebe already_answered;
// reenvio idêntico (mesmo client_id) devolve o resultado original sem duplicar.
func (f *FormLinkAPI) Submit(ctx context.Context, token, receipt string, body SubmitBody, canonical map[string]any) (*SubmitResult, error) {
	if err := ValidateSubmitBody(&body); err != nil {
		return nil, err
	}
	ref, ok, err := f.resolve(ctx, token)
	if err != nil {
		return nil, err
	}
	if !ok {
		return nil, errLinkUnavailable()
	}
	if err := f.requireEnabled(ctx, ref.TenantID); err != nil {
		return nil, err
	}
	auto := f.svc.automations(ctx, ref.TenantID)

	var res *SubmitResult
	err = f.tenantTx(ctx, ref.TenantID, func(tx pgx.Tx, q *dbgen.Queries) error {
		// resposta única: o lock da linha serializa envios concorrentes do mesmo link
		l, err := q.GetFormLinkForUpdate(ctx, ref.ID)
		if err != nil {
			return fmt.Errorf("formlink: ler: %w", err)
		}
		if l.AnsweredAt.Valid {
			if l.AnswerClientID != nil && *l.AnswerClientID == body.ClientID && l.ChecklistID != nil {
				// o reenvio também exige o comprovante do código (quando o link exige): sem ele,
				// a mesma resposta de quem não validou o código
				if !f.replayReceiptOK(l, receipt) {
					return errReceiptRequired
				}
				cl, rerr := q.GetChecklistResultByID(ctx, *l.ChecklistID)
				if rerr != nil {
					return fmt.Errorf("formlink: reenvio: %w", rerr)
				}
				res = &SubmitResult{Accepted: true, Replay: true, Result: cl.Result, Protocol: cl.ID, AnsweredAt: l.AnsweredAt.Time}
				return nil
			}
			return errLinkState(OpenAnswered)
		}
		lc, err := f.loadActiveLink(ctx, q, ref.ID, receipt, false)
		if err != nil {
			return err
		}
		if body.VersionID != nil && *body.VersionID != lc.version.ID {
			return &linkErr{status: 409, code: "version_mismatch", title: "Conflito",
				detail: "A versão do formulário não é a fixada neste link. Reabra o link."}
		}
		if l.VehicleID == nil {
			return &linkErr{status: 409, code: "link_without_asset", title: "Conflito",
				detail: "Este link não tem ativo; a resposta não pode ser gravada."}
		}

		// mídia: cada arquivo citado precisa ter sido enviado por ESTE link, com o tamanho declarado
		uploads, err := q.ListFormLinkUploads(ctx, l.ID)
		if err != nil {
			return fmt.Errorf("formlink: arquivos: %w", err)
		}
		bySha := make(map[string]dbgen.FormLinkUpload, len(uploads))
		for _, u := range uploads {
			bySha[hex.EncodeToString(u.Sha256)] = u
		}
		keys := map[string]string{}
		type cited struct {
			sha         string
			bytes       int
			contentType string
		}
		var citedFiles []cited
		var photos []genapi.SyncPhoto
		if body.Photos != nil {
			photos = *body.Photos
		}
		seen := map[string]bool{}
		for _, ph := range photos {
			sha := strings.ToLower(ph.Sha256)
			if seen[sha] {
				return &errSubmitRejected{"duplicate_media", "o mesmo arquivo foi citado mais de uma vez"}
			}
			seen[sha] = true
			citedFiles = append(citedFiles, cited{sha, ph.Bytes, string(ph.ContentType)})
		}
		if body.Signature != nil {
			sha := strings.ToLower(body.Signature.Sha256)
			if seen[sha] {
				return &errSubmitRejected{"duplicate_media", "o mesmo arquivo foi citado mais de uma vez"}
			}
			citedFiles = append(citedFiles, cited{sha, body.Signature.Bytes, string(body.Signature.ContentType)})
		}
		for _, c := range citedFiles {
			u, ok := bySha[c.sha]
			if !ok || int(u.Bytes) != c.bytes || u.ContentType != c.contentType {
				return &errSubmitRejected{"media_not_uploaded", "arquivo não enviado por este link (ou com tipo/tamanho diferente do declarado)"}
			}
			if f.svc.s3 == nil {
				return &linkErr{status: 503, code: "storage_unavailable", title: "Serviço indisponível",
					detail: "O armazenamento de arquivos não está disponível."}
			}
			size, herr := f.svc.s3.Head(ctx, u.ObjectKey)
			if errors.Is(herr, s3.ErrObjectNotFound) || (herr == nil && size != int64(c.bytes)) {
				return &errSubmitRejected{"media_not_uploaded", "o arquivo anunciado não chegou ao armazenamento com o tamanho declarado"}
			}
			if herr != nil {
				return fmt.Errorf("formlink: conferir arquivo: %w", herr)
			}
			keys[c.sha] = u.ObjectKey
		}

		// o checklist: id do cliente NUNCA vira client_id da ingestão (evita colidir com o
		// de outro checklist da empresa); o servidor decide veículo, versão e o relógio final
		now := f.now()
		started := now
		if body.StartedAt != nil {
			started = body.StartedAt.UTC()
		}
		if l.FirstOpenedAt.Valid && started.Before(l.FirstOpenedAt.Time) {
			started = l.FirstOpenedAt.Time
		}
		if started.After(now) {
			started = now
		}
		serverClientID, err := uuid.NewV7()
		if err != nil {
			return fmt.Errorf("formlink: uuid: %w", err)
		}
		sum, err := PayloadHash(canonical)
		if err != nil {
			return fmt.Errorf("formlink: hash do corpo: %w", err)
		}
		cl := &genapi.SyncChecklist{
			ClientId: serverClientID, StartedAt: started, CompletedAt: now,
			TemplateVersionId: lc.version.ID, PayloadHash: hex.EncodeToString(sum[:]),
			Vehicles: []genapi.SyncVehicle{{VehicleId: *l.VehicleID, Role: genapi.VehicleRolePrimary}},
			Items:    body.Items, HeaderValues: body.HeaderValues, Signature: body.Signature, OdometerKm: body.OdometerKm,
		}
		if body.Photos != nil {
			cl.Photos = body.Photos
		}
		meta := map[string]any{
			"link_id": l.ID.String(), "token_last4": l.TokenLast4,
			"responder":           map[string]any{"name": body.Responder.Name, "email": body.Responder.Email, "phone": body.Responder.Phone},
			"email_code_verified": l.RequireEmailCode,
		}
		if body.StartedAt != nil {
			meta["client_started_at"] = body.StartedAt.UTC().Format(time.RFC3339)
		}
		if body.CompletedAt != nil {
			meta["client_completed_at"] = body.CompletedAt.UTC().Format(time.RFC3339)
		}
		if rErr := ValidateFormLinkSubmission(lc.version.Schema, body.Items); rErr != nil {
			if rErr.ItemCode != "" {
				return &errItemRejected{errSubmitRejected: &errSubmitRejected{rErr.Code, rErr.Message}, item: rErr.ItemCode}
			}
			return &errSubmitRejected{rErr.Code, rErr.Message}
		}
		linkMeta := &ingestLink{Meta: meta, MediaKeys: keys}
		accepted, rej, err := f.svc.ingestTx(ctx, tx, q, l.TenantID,
			ingestWho{Link: linkMeta}, cl, auto)
		if err != nil {
			return err
		}
		if rej != nil {
			if item := linkMeta.RejectedItem; item != "" {
				return &errItemRejected{errSubmitRejected: &errSubmitRejected{rej.Code, rej.Message}, item: item}
			}
			return &errSubmitRejected{rej.Code, rej.Message}
		}
		clientID := body.ClientID
		checklistID := accepted.Id
		if err := q.MarkFormLinkAnswered(ctx, dbgen.MarkFormLinkAnsweredParams{
			ID: l.ID, ChecklistID: &checklistID, AnswerClientID: &clientID}); err != nil {
			return fmt.Errorf("formlink: marcar respondido: %w", err)
		}
		if err := insertAudit(ctx, q, l.TenantID, uuid.Nil, "form_link.answer", "form_link", l.ID,
			map[string]any{"checklist_id": checklistID.String(), "result": string(accepted.Result),
				"token_last4": l.TokenLast4}, remoteIP(ctx)); err != nil {
			return err
		}
		res = &SubmitResult{Accepted: true, Result: string(accepted.Result), Protocol: checklistID, AnsweredAt: now}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return res, nil
}

// mapBrandingRaw lê a marca (jsonb) do tenant; vazia/ilegível → nil.
func mapBrandingRaw(raw []byte) *genapi.Branding {
	if len(raw) == 0 || string(raw) == "{}" {
		return nil
	}
	var b genapi.Branding
	if err := json.Unmarshal(raw, &b); err != nil {
		return nil
	}
	return &b
}

// submitHasContent: o envio precisa ter ao menos uma resposta, um arquivo (foto ou assinatura)
// ou um campo de cabeçalho preenchido. A grade pode vir vazia (formulário só de mídia).
func submitHasContent(b *SubmitBody) bool {
	if len(b.Items) > 0 || b.Signature != nil || (b.Photos != nil && len(*b.Photos) > 0) {
		return true
	}
	if b.HeaderValues != nil {
		for _, v := range *b.HeaderValues {
			if strings.TrimSpace(v) != "" {
				return true
			}
		}
	}
	return false
}
