package ops

// portal_links.go — situação e reemissão dos links de aprovação de orçamento e dos convites de
// cotação (migration 0106). Mesmo desenho do link da oficina: o banco guarda só o hash; o link
// completo aparece UMA vez, na resposta de reemitir (e, na primeira vez, na resposta de quem cria o
// orçamento ou o convite); reemitir troca o hash, então o link anterior deixa de abrir; todo link
// tem validade (30 dias).

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// PortalLinkTTL é a validade de um link novo.
const PortalLinkTTL = 30 * 24 * time.Hour

// PortalLinkView é a situação de um link: nunca traz o token, só os 4 últimos caracteres.
type PortalLinkView struct {
	Status     string `json:"status"` // active | expired | revoked
	TokenLast4 string `json:"token_last4"`
	ExpiresAt  string `json:"expires_at,omitempty"`
	RevokedAt  string `json:"revoked_at,omitempty"`
}

// IssuedPortalLink é a resposta de reemitir: a ÚNICA vez em que o link completo aparece.
type IssuedPortalLink struct {
	Link  PortalLinkView `json:"link"`
	Token string         `json:"token"`
	Path  string         `json:"path"` // caminho da página pública do site
	URL   string         `json:"url,omitempty"`
}

func portalLinkView(last4 *string, expires, revoked *time.Time) PortalLinkView {
	v := PortalLinkView{}
	if last4 != nil {
		v.TokenLast4 = *last4
	}
	if expires != nil {
		v.ExpiresAt = expires.UTC().Format(time.RFC3339)
	}
	switch {
	case revoked != nil:
		v.Status, v.RevokedAt = "revoked", revoked.UTC().Format(time.RFC3339)
	case expires != nil && !expires.After(time.Now()):
		v.Status = "expired"
	default:
		v.Status = "active"
	}
	return v
}

func (s *Service) issuedPortalLink(pathPrefix, token, last4 string, expires time.Time) IssuedPortalLink {
	out := IssuedPortalLink{Token: token, Path: pathPrefix + token,
		Link: PortalLinkView{Status: "active", TokenLast4: last4, ExpiresAt: expires.UTC().Format(time.RFC3339)}}
	if s.workshop.WebOrigin != "" {
		out.URL = s.workshop.WebOrigin + out.Path
	}
	return out
}

// ---------- orçamento ----------

// GetBudgetLink devolve a situação do link de aprovação do orçamento.
func (s *Service) GetBudgetLink(ctx context.Context, scope kxdb.Scope, id string) (PortalLinkView, error) {
	var v PortalLinkView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var last4 *string
		var expires, revoked *time.Time
		if err := tx.QueryRow(ctx, `select external_token_last4, external_token_expires_at, external_token_revoked_at
		                              from budgets where id = $1::uuid`, id).Scan(&last4, &expires, &revoked); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		v = portalLinkView(last4, expires, revoked)
		return nil
	})
	return v, err
}

// ReissueBudgetLink gera outro link para o orçamento e invalida o anterior. Orçamento já aprovado
// ou reprovado não tem o que reenviar.
func (s *Service) ReissueBudgetLink(ctx context.Context, scope kxdb.Scope, id string) (IssuedPortalLink, error) {
	token, hash, last4, err := newWorkshopToken()
	if err != nil {
		return IssuedPortalLink{}, err
	}
	expires := time.Now().Add(PortalLinkTTL)
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, `select status from budgets where id = $1::uuid for update`, id).Scan(&status); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		if status == "approved" || status == "rejected" {
			return friendly("Este orçamento já foi decidido; não há link para reenviar.")
		}
		_, err := tx.Exec(ctx, `
			update budgets set external_token = '', external_token_hash = $2, external_token_last4 = $3,
			       external_token_expires_at = $4, external_token_revoked_at = null, updated_at = now()
			 where id = $1::uuid`, id, hash, last4, expires)
		return mapWriteError(err)
	})
	if err != nil {
		return IssuedPortalLink{}, err
	}
	return s.issuedPortalLink("/orcamento-aprovacao/", token, last4, expires), nil
}

// ---------- convite de cotação ----------

// GetInviteLink devolve a situação do link do convite de cotação.
func (s *Service) GetInviteLink(ctx context.Context, scope kxdb.Scope, id string) (PortalLinkView, error) {
	var v PortalLinkView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var last4 *string
		var expires, revoked *time.Time
		if err := tx.QueryRow(ctx, `select token_last4, expires_at, revoked_at from acquisition_invites where id = $1::uuid`, id).
			Scan(&last4, &expires, &revoked); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		v = portalLinkView(last4, expires, revoked)
		return nil
	})
	return v, err
}

// ReissueInviteLink gera outro link para o fornecedor do convite e invalida o anterior (inclusive
// um link vencido ou revogado volta a valer, com token novo).
func (s *Service) ReissueInviteLink(ctx context.Context, scope kxdb.Scope, id string) (IssuedPortalLink, error) {
	token, hash, last4, err := newWorkshopToken()
	if err != nil {
		return IssuedPortalLink{}, err
	}
	expires := time.Now().Add(PortalLinkTTL)
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			update acquisition_invites set token = '', token_hash = $2, token_last4 = $3, expires_at = $4, revoked_at = null
			 where id = $1::uuid`, id, hash, last4, expires)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
	if err != nil {
		return IssuedPortalLink{}, err
	}
	return s.issuedPortalLink("/cotacao-externa/", token, last4, expires), nil
}

// ---------- rotas (/v1/ops) ----------

// registerPortalLinkRoutes: situação e reemissão dos links de orçamento e de convite de cotação.
// Papel mínimo: roleguard.go (GET lê, POST é do gestor). Módulo: access/routes.go
// (/ops/budgets/** e /ops/acquisition-invites/**).
func (a *API) registerPortalLinkRoutes(r chi.Router) {
	r.Get("/budgets/{id}/link", a.linkHandler(func(r *http.Request, p kxdb.Scope, id string) (any, error) {
		return a.svc.GetBudgetLink(r.Context(), p, id)
	}, http.StatusOK))
	r.Post("/budgets/{id}/reissue-link", a.linkHandler(func(r *http.Request, p kxdb.Scope, id string) (any, error) {
		return a.svc.ReissueBudgetLink(r.Context(), p, id)
	}, http.StatusCreated))
	r.Get("/acquisition-invites/{id}/link", a.linkHandler(func(r *http.Request, p kxdb.Scope, id string) (any, error) {
		return a.svc.GetInviteLink(r.Context(), p, id)
	}, http.StatusOK))
	r.Post("/vehicles/{id}/qr/rotate", a.linkHandler(func(r *http.Request, p kxdb.Scope, id string) (any, error) {
		return a.svc.RotateVehicleQR(r.Context(), p, id)
	}, http.StatusOK))
	r.Post("/acquisition-invites/{id}/reissue-link", a.linkHandler(func(r *http.Request, p kxdb.Scope, id string) (any, error) {
		return a.svc.ReissueInviteLink(r.Context(), p, id)
	}, http.StatusCreated))
}

func (a *API) linkHandler(do func(r *http.Request, scope kxdb.Scope, id string) (any, error), okStatus int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		p, ok := opsPrincipal(w, r)
		if !ok {
			return
		}
		id := chi.URLParam(r, "id")
		if !isUUID(id) {
			writeError(w, http.StatusNotFound, ErrNotFound.Error())
			return
		}
		out, err := do(r, p.Scope, id)
		if err != nil {
			writeServiceError(w, err)
			return
		}
		writeJSON(w, okStatus, out)
	}
}

// ---------- QR do veículo ----------

// RotatedVehicleQR é a resposta de trocar o código do QR do veículo.
type RotatedVehicleQR struct {
	VehicleID string `json:"vehicle_id"`
	QRCode    string `json:"qr_code"`
}

// RotateVehicleQR troca o código do QR do veículo por um novo (16 bytes aleatórios). O código
// anterior deixa de abrir a linha do tempo pública, a vistoria externa e a busca do aplicativo:
// o adesivo impresso com ele precisa ser trocado. É assim que um QR é revogado.
func (s *Service) RotateVehicleQR(ctx context.Context, scope kxdb.Scope, vehicleID string) (RotatedVehicleQR, error) {
	out := RotatedVehicleQR{VehicleID: vehicleID}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		err := tx.QueryRow(ctx, `
			update vehicles set qr_code = encode(gen_random_bytes(16), 'hex'), updated_at = now()
			 where id = $1::uuid returning qr_code`, vehicleID).Scan(&out.QRCode)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return mapWriteError(err)
		}
		var actor *string
		if scope.UserID != uuid.Nil {
			a := scope.UserID.String()
			actor = &a
		}
		_, err = tx.Exec(ctx, `
			insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id)
			values ($1::uuid, $2::uuid, 'vehicle.qr_rotate', 'vehicle', $3::uuid)`, scope.TenantID.String(), actor, vehicleID)
		return mapWriteError(err)
	})
	return out, err
}
