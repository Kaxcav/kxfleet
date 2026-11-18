package checklist

// formlink.go — formulário por link, lado da EMPRESA (rotas autenticadas em /ops):
// criar, listar e cancelar links de um formulário publicado. O lado público (abrir,
// código por e-mail, mídia, enviar) está em formlink_public.go; as rotas, em
// formlink_http.go. Contrato completo: docs/frentes/API-formulario-por-link.md.
//
// O token é aleatório (32 bytes) e só aparece na resposta da CRIAÇÃO: o banco guarda
// o hash e os 4 últimos caracteres. Tudo é por empresa (RLS) e a função inteira
// obedece à chave saida.portais_externos da Central de controle (cancelar nunca é
// bloqueado: só reduz exposição).

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/redis/go-redis/v9"

	"kxfleet/api/internal/access"
	genapi "kxfleet/api/internal/gen/api"
	dbgen "kxfleet/api/internal/gen/db"
	"kxfleet/api/internal/platform/auth"
	kxdb "kxfleet/api/internal/platform/db"
	"kxfleet/api/internal/platform/httpx"
)

// ExternalMailer enfileira e-mail para quem NÃO tem usuário (implementado por
// notifications.Service). sensitive: o corpo traz segredo (código) e não vai para log.
type ExternalMailer interface {
	EnqueueExternalEmail(ctx context.Context, tx pgx.Tx, tenantID uuid.UUID, to, subject, html string, sensitive bool) error
}

// FormLinkConfig injeta o que o formulário por link precisa fora do banco.
type FormLinkConfig struct {
	WebOrigin string             // base da URL copiada pelo admin (…/checklist/aberto/{token})
	Mailer    ExternalMailer     // código por e-mail; nil → código por e-mail indisponível (503)
	Limiter   *auth.Limiter      // limite de requisições por IP e por token; nil → sem limite
	Attempts  *auth.AttemptGuard // tentativas erradas de código; nil → verificação indisponível (503)
	IPLimit   int                // pedidos por IP por minuto nas rotas públicas (0 → 120)
	Now       func() time.Time   // relógio (testes); nil → time.Now
}

// NewFormLinkAttemptGuard monta o guarda de tentativas do código (5 erros em 15 min),
// o mesmo mecanismo (AttemptGuard sobre o Redis) da confirmação da Central de controle.
func NewFormLinkAttemptGuard(rdb *redis.Client) *auth.AttemptGuard {
	return auth.NewAttemptGuard(rdb, formLinkCodeMaxFails, formLinkCodeWindow)
}

// FormLinkAPI agrupa as operações e as rotas do formulário por link.
type FormLinkAPI struct {
	svc *Service
	cfg FormLinkConfig
}

// NewFormLinkAPI cria a API sobre o serviço de checklist (reusa ingestão, mídia e política).
func NewFormLinkAPI(svc *Service, cfg FormLinkConfig) *FormLinkAPI {
	return &FormLinkAPI{svc: svc, cfg: cfg}
}

func (f *FormLinkAPI) now() time.Time {
	if f.cfg.Now != nil {
		return f.cfg.Now().UTC()
	}
	return time.Now().UTC()
}

// linkErr é um erro de domínio com a resposta Problem correspondente.
type linkErr struct {
	status     int
	code       string
	title      string
	detail     string
	fields     []genapi.FieldError
	retryAfter time.Duration
}

func (e *linkErr) Error() string { return e.code + ": " + e.detail }

var errModuleDisabled = &linkErr{
	status: 403, code: access.CodeModuleDisabled, title: "Função desligada",
	detail: "A função «Links e portais externos» (" + access.KeySaidaPortaisExt + ") está desligada pela Central de controle desta empresa.",
	fields: []genapi.FieldError{{Field: "toggle_id", Message: access.KeySaidaPortaisExt}},
}

// requireEnabled aplica a chave saida.portais_externos (política lida uma vez por chamada).
func (f *FormLinkAPI) requireEnabled(ctx context.Context, tenantID uuid.UUID) error {
	ok, err := access.Enabled(ctx, f.svc.policy, tenantID, access.KeySaidaPortaisExt)
	if err != nil {
		return &linkErr{status: 503, code: "policy_unavailable", title: "Serviço indisponível",
			detail: "Não foi possível ler a política da Central de controle; tente novamente."}
	}
	if !ok {
		return errModuleDisabled
	}
	return nil
}

func canManageLinks(p httpx.Principal) bool {
	return p.HasRole(genapi.MembershipRoleTenantAdmin, genapi.MembershipRoleManager)
}

// ---- visão do admin -------------------------------------------------------------

// LinkView é o link como o admin o enxerga: nunca traz o token, só os 4 últimos caracteres.
type LinkView struct {
	ID               uuid.UUID  `json:"id"`
	TemplateID       uuid.UUID  `json:"template_id"`
	Status           string     `json:"status"` // active | answered | expired | cancelled
	VehicleID        *uuid.UUID `json:"vehicle_id"`
	VehiclePlate     *string    `json:"vehicle_plate"`
	RecipientEmail   *string    `json:"recipient_email"`
	RequireEmailCode bool       `json:"require_email_code"`
	Note             *string    `json:"note"`
	TokenLast4       string     `json:"token_last4"`
	ExpiresAt        time.Time  `json:"expires_at"`
	CreatedAt        time.Time  `json:"created_at"`
	CreatedByID      *uuid.UUID `json:"created_by_id"`
	CreatedByName    *string    `json:"created_by_name"`
	FirstOpenedAt    *time.Time `json:"first_opened_at"`
	AnsweredAt       *time.Time `json:"answered_at"`
	CancelledAt      *time.Time `json:"cancelled_at"`
	ChecklistID      *uuid.UUID `json:"checklist_id"`
	ResponderName    *string    `json:"responder_name"`
}

// CreatedLink é a resposta da criação: a ÚNICA vez em que o token aparece.
type CreatedLink struct {
	LinkView
	Token string `json:"token"`
	Path  string `json:"path"` // /checklist/aberto/{token}
	URL   string `json:"url"`  // WebOrigin + path
}

// CreateLinkInput é o corpo de POST /ops/forms/{templateId}/links.
type CreateLinkInput struct {
	VehicleID        *uuid.UUID `json:"vehicle_id"`
	RecipientEmail   string     `json:"recipient_email"`
	ExpiresInDays    *int       `json:"expires_in_days"`
	RequireEmailCode bool       `json:"require_email_code"`
	Note             string     `json:"note"`
}

// Create cria um link para um formulário PUBLICADO. O ativo é obrigatório: a ingestão
// exige veículo primário (checklist_vehicles, NC e O.S. nascem dele) e deixar o terceiro
// digitar uma placa permitiria sondar a frota da empresa pelo link.
func (f *FormLinkAPI) Create(ctx context.Context, p httpx.Principal, templateID uuid.UUID, in CreateLinkInput) (*CreatedLink, error) {
	if !canManageLinks(p) {
		return nil, ErrForbidden
	}
	if err := f.requireEnabled(ctx, p.ActiveTenantID); err != nil {
		return nil, err
	}
	now := f.now()
	var verrs []genapi.FieldError
	expires, err := ExpiryFromDays(now, in.ExpiresInDays)
	if err != nil {
		verrs = append(verrs, genapi.FieldError{Field: "expires_in_days", Message: err.Error()})
	}
	email, err := NormalizeRecipientEmail(in.RecipientEmail)
	if err != nil {
		verrs = append(verrs, genapi.FieldError{Field: "recipient_email", Message: err.Error()})
	}
	if in.RequireEmailCode && email == "" {
		verrs = append(verrs, genapi.FieldError{Field: "require_email_code",
			Message: "exigir código por e-mail só é possível com e-mail do destinatário"})
	}
	if len([]rune(in.Note)) > formLinkMaxNoteLen {
		verrs = append(verrs, genapi.FieldError{Field: "note",
			Message: fmt.Sprintf("nota interna aceita até %d caracteres", formLinkMaxNoteLen)})
	}
	if in.VehicleID == nil {
		verrs = append(verrs, genapi.FieldError{Field: "vehicle_id",
			Message: "informe o ativo: o checklist respondido por link é gravado no veículo do link"})
	}
	if len(verrs) > 0 {
		return nil, &ValidationError{Fields: verrs}
	}

	token, hash, last4, err := NewLinkToken()
	if err != nil {
		return nil, err
	}
	var out *CreatedLink
	err = f.svc.inTx(ctx, p, func(tx pgx.Tx, q *dbgen.Queries) error {
		tpl, err := q.GetTemplate(ctx, templateID)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("formlink: formulário: %w", err)
		}
		if tpl.Status != "active" || tpl.CurrentVersion == 0 {
			return fieldErr("template_id", "o formulário precisa estar ativo e ter uma versão publicada")
		}
		if _, err := q.GetTemplatePublished(ctx, templateID); err != nil {
			if isNoRows(err) {
				return fieldErr("template_id", "o formulário precisa estar ativo e ter uma versão publicada")
			}
			return fmt.Errorf("formlink: versão publicada: %w", err)
		}
		veh, err := q.GetVehicle(ctx, *in.VehicleID)
		if isNoRows(err) || (err == nil && !inUnitScope(p, veh.UnitID)) {
			return fieldErr("vehicle_id", "ativo não encontrado")
		}
		if err != nil {
			return fmt.Errorf("formlink: ativo: %w", err)
		}
		creator := p.UserID
		row, err := q.InsertFormLink(ctx, dbgen.InsertFormLinkParams{
			TenantID: p.ActiveTenantID, TemplateID: templateID, VehicleID: &veh.ID,
			RecipientEmail: pgText(strPtrOrNil(email)), RequireEmailCode: in.RequireEmailCode,
			Note: pgText(strPtrOrNil(in.Note)), TokenHash: hash, TokenLast4: last4,
			ExpiresAt: pgTS(expires), CreatedBy: &creator,
		})
		if err != nil {
			return fmt.Errorf("formlink: inserir: %w", err)
		}
		// auditoria SEM token e sem e-mail em claro
		if err := insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "form_link.create", "form_link", row.ID,
			map[string]any{"template_id": templateID.String(), "vehicle_id": veh.ID.String(),
				"expires_at": expires.Format(time.RFC3339), "require_email_code": in.RequireEmailCode,
				"has_recipient": email != "", "token_last4": last4}, remoteIP(ctx)); err != nil {
			return err
		}
		plate := veh.Plate
		out = &CreatedLink{
			LinkView: LinkView{
				ID: row.ID, TemplateID: templateID, Status: LinkStatusActive,
				VehicleID: &veh.ID, VehiclePlate: &plate, RecipientEmail: strPtrOrNil(email),
				RequireEmailCode: in.RequireEmailCode, Note: strPtrOrNil(in.Note), TokenLast4: last4,
				ExpiresAt: expires, CreatedAt: row.CreatedAt.Time, CreatedByID: &creator,
			},
			Token: token,
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	out.Path = "/checklist/aberto/" + token
	out.URL = f.cfg.WebOrigin + out.Path
	return out, nil
}

// List devolve os links de um formulário, do mais novo para o mais antigo (até 200).
func (f *FormLinkAPI) List(ctx context.Context, p httpx.Principal, templateID uuid.UUID, limit int) ([]LinkView, error) {
	if !canManageLinks(p) {
		return nil, ErrForbidden
	}
	if limit <= 0 || limit > 200 {
		limit = 100
	}
	now := f.now()
	items := []LinkView{}
	err := f.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		if _, err := q.GetTemplate(ctx, templateID); err != nil {
			if isNoRows(err) {
				return ErrNotFound
			}
			return fmt.Errorf("formlink: formulário: %w", err)
		}
		rows, err := q.ListFormLinksByTemplate(ctx, dbgen.ListFormLinksByTemplateParams{
			TenantID: p.ActiveTenantID, TemplateID: templateID, Lim: int32(limit)})
		if err != nil {
			return fmt.Errorf("formlink: listar: %w", err)
		}
		for _, r := range rows {
			facts := linkFacts{ExpiresAt: r.ExpiresAt.Time, CancelledAt: timePtr(r.CancelledAt), AnsweredAt: timePtr(r.AnsweredAt)}
			v := LinkView{
				ID: r.ID, TemplateID: r.TemplateID, Status: LinkStatus(now, facts), VehicleID: r.VehicleID,
				VehiclePlate: textPtr(r.VehiclePlate), RecipientEmail: textPtr(r.RecipientEmail),
				RequireEmailCode: r.RequireEmailCode, Note: textPtr(r.Note), TokenLast4: r.TokenLast4,
				ExpiresAt: r.ExpiresAt.Time, CreatedAt: r.CreatedAt.Time, CreatedByID: r.CreatedBy,
				CreatedByName: textPtr(r.CreatedByName), FirstOpenedAt: timePtr(r.FirstOpenedAt),
				AnsweredAt: timePtr(r.AnsweredAt), CancelledAt: timePtr(r.CancelledAt), ChecklistID: r.ChecklistID,
				ResponderName: strPtrOrNil(r.ResponderName),
			}
			items = append(items, v)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return items, nil
}

// Cancel cancela um link ainda não respondido. Repetir é idempotente; link respondido → conflito.
// Não consulta a chave da Central: revogar nunca pode ser bloqueado.
func (f *FormLinkAPI) Cancel(ctx context.Context, p httpx.Principal, linkID uuid.UUID) (*LinkView, error) {
	if !canManageLinks(p) {
		return nil, ErrForbidden
	}
	var view *LinkView
	err := f.svc.inTx(ctx, p, func(_ pgx.Tx, q *dbgen.Queries) error {
		l, err := q.GetFormLinkForUpdate(ctx, linkID)
		if isNoRows(err) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("formlink: ler: %w", err)
		}
		if l.AnsweredAt.Valid {
			return &linkErr{status: 409, code: "already_answered", title: "Conflito",
				detail: "Este link já foi respondido e não pode mais ser cancelado."}
		}
		if !l.CancelledAt.Valid {
			actor := p.UserID
			if _, err := q.CancelFormLink(ctx, dbgen.CancelFormLinkParams{CancelledBy: &actor, ID: linkID}); err != nil {
				return fmt.Errorf("formlink: cancelar: %w", err)
			}
			if err := insertAudit(ctx, q, p.ActiveTenantID, p.UserID, "form_link.cancel", "form_link", linkID,
				map[string]any{"template_id": l.TemplateID.String(), "token_last4": l.TokenLast4}, remoteIP(ctx)); err != nil {
				return err
			}
			l.CancelledAt = pgtype.Timestamptz{Time: f.now(), Valid: true}
		}
		view = &LinkView{
			ID: l.ID, TemplateID: l.TemplateID, VehicleID: l.VehicleID,
			Status:         LinkStatus(f.now(), linkFacts{ExpiresAt: l.ExpiresAt.Time, CancelledAt: timePtr(l.CancelledAt)}),
			RecipientEmail: textPtr(l.RecipientEmail), RequireEmailCode: l.RequireEmailCode, Note: textPtr(l.Note),
			TokenLast4: l.TokenLast4, ExpiresAt: l.ExpiresAt.Time, CreatedAt: l.CreatedAt.Time, CreatedByID: l.CreatedBy,
			FirstOpenedAt: timePtr(l.FirstOpenedAt), CancelledAt: timePtr(l.CancelledAt),
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return view, nil
}

func strPtrOrNil(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}

// tenantTx roda fn numa transação com o escopo RLS só do tenant (resposta pública:
// não há usuário; o tenant vem do link, nunca do cliente).
func (f *FormLinkAPI) tenantTx(ctx context.Context, tenantID uuid.UUID, fn func(tx pgx.Tx, q *dbgen.Queries) error) error {
	return f.svc.pools.WithRequestTx(ctx, kxdb.Scope{TenantID: tenantID}, func(tx pgx.Tx) error {
		return fn(tx, dbgen.New(tx))
	})
}
