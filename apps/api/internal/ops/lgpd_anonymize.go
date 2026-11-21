package ops

// lgpd_anonymize.go — anonimização a pedido do titular (LGPD) em /v1/ops/lgpd/... (só administrador,
// garantido pelo roleGuard em roleguard.go). Atende os três tipos de titular:
//   - condutor (drivers + driver_cnh_files + objetos da CNH no armazenamento);
//   - usuário (users + driver_profiles + memberships + tokens + sessões);
//   - quem respondeu por link (checklists.metadata.link.responder + form_links.recipient_email).
//
// Troca o nome por "Pessoa anonimizada <código curto>", apaga todos os dados pessoais e arquivos
// da CNH, preserva os registros operacionais (checklists, O.S., não conformidades, fotos e
// assinaturas) apontando para a pessoa anonimizada e registra na trilha de auditoria sem nenhum
// dado pessoal apagado (somente tipo, identificador e quem pediu).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// SessionInvalidator encerra as sessões web e tokens de renovação de um usuário.
type SessionInvalidator interface {
	InvalidateSessions(ctx context.Context, userID uuid.UUID) error
}

// SetSessionInvalidator liga o invalidador de sessões ao serviço e à API de operação.
func (s *Service) SetSessionInvalidator(inv SessionInvalidator) {
	if s != nil {
		s.sessions = inv
	}
}

// SetSessionInvalidator liga o invalidador de sessões ao serviço subjacente da API.
func (a *API) SetSessionInvalidator(inv SessionInvalidator) {
	if a != nil && a.svc != nil {
		a.svc.SetSessionInvalidator(inv)
	}
}

// AnonymizeRequest é o corpo opcional das rotas /v1/ops/lgpd/.../anonymize.
// Quando confirm_name é informado, precisa coincidir com o nome atual da pessoa.
type AnonymizeRequest struct {
	ConfirmName string `json:"confirm_name"`
}

// AnonymizeResult é a resposta de qualquer anonimização a pedido.
type AnonymizeResult struct {
	ID             string `json:"id"`
	Type           string `json:"type"`
	AnonymizedName string `json:"anonymized_name"`
}

func (a *API) registerLGPDRoutes(r chi.Router) {
	r.Post("/lgpd/drivers/{id}/anonymize", a.anonymizeDriver)
	r.Post("/lgpd/users/{id}/anonymize", a.anonymizeUser)
	r.Post("/lgpd/checklists/{id}/anonymize", a.anonymizeChecklistResponder)
	r.Post("/lgpd/checklists/{id}/anonymize-responder", a.anonymizeChecklistResponder)
}

func clientIPForAudit(r *http.Request) string {
	if r == nil || r.RemoteAddr == "" {
		return ""
	}
	host := r.RemoteAddr
	if h, _, err := net.SplitHostPort(host); err == nil {
		host = h
	}
	if addr, err := netip.ParseAddr(host); err == nil {
		return addr.String()
	}
	return ""
}

func insertOpsAuditTx(ctx context.Context, tx pgx.Tx, tenantID, actorUserID uuid.UUID, targetType string, targetID uuid.UUID, ip string) error {
	diffBytes, err := json.Marshal(map[string]any{
		"type":         targetType,
		"id":           targetID.String(),
		"requested_by": actorUserID.String(),
	})
	if err != nil {
		return fmt.Errorf("lgpd: serializar auditoria: %w", err)
	}
	var actorArg string
	if actorUserID != uuid.Nil {
		actorArg = actorUserID.String()
	}
	_, err = tx.Exec(ctx, `
		insert into audit_log (tenant_id, actor_user_id, action, target_type, target_id, diff, ip)
		values ($1::uuid, nullif($2,'')::uuid, 'lgpd.anonymize', $3, $4::uuid, $5::jsonb, nullif($6,'')::inet)`,
		tenantID.String(), actorArg, targetType, targetID.String(), diffBytes, ip,
	)
	if err != nil {
		return fmt.Errorf("lgpd: gravar auditoria: %w", err)
	}
	return nil
}

// AnonymizeDriver anonimiza o cadastro de um condutor na empresa ativa, apaga os arquivos da CNH
// do banco e do armazenamento de objetos e registra na trilha de auditoria sem dados pessoais.
func (s *Service) AnonymizeDriver(ctx context.Context, scope kxdb.Scope, driverID, confirmName, ip string) (AnonymizeResult, error) {
	didStr, err := parseID(driverID)
	if err != nil {
		return AnonymizeResult{}, err
	}
	did, err := uuid.Parse(didStr)
	if err != nil {
		return AnonymizeResult{}, ErrNotFound
	}
	anonName := AnonymizedPersonName(did)
	var keys []string

	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var currentName string
		if err := tx.QueryRow(ctx, `select name from drivers where id = $1::uuid for update`, didStr).Scan(&currentName); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapDriverWriteError(err)
		}
		if IsAnonymizedPersonName(currentName) {
			return friendly("Este condutor já foi anonimizado.")
		}
		if trimmed := strings.TrimSpace(confirmName); trimmed == "" {
			return friendly("Digite o nome da pessoa para confirmar.")
		} else if !strings.EqualFold(trimmed, strings.TrimSpace(currentName)) {
			return friendly("O nome digitado não confere com o cadastro do condutor.")
		}

		rows, err := tx.Query(ctx, `select object_key from driver_cnh_files where driver_id = $1::uuid`, didStr)
		if err != nil {
			return err
		}
		for rows.Next() {
			var key string
			if err := rows.Scan(&key); err != nil {
				rows.Close()
				return err
			}
			keys = append(keys, key)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `delete from driver_cnh_files where driver_id = $1::uuid`, didStr); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			update drivers
			   set name = $2,
			       email = '',
			       phone = '',
			       whatsapp = '',
			       cpf_masked = '',
			       cpf_hash = '',
			       rg_masked = '',
			       cnh_number = '',
			       cnh_category = '',
			       cnh_expires_at = null,
			       address = '',
			       address_complement = '',
			       status = 'inactive',
			       updated_at = now()
			 where id = $1::uuid`,
			didStr, anonName,
		); err != nil {
			return mapDriverWriteError(err)
		}

		return insertOpsAuditTx(ctx, tx, scope.TenantID, scope.UserID, "driver", did, ip)
	})
	if err != nil {
		return AnonymizeResult{}, err
	}

	s.deleteStoredObjects(ctx, keys)
	return AnonymizeResult{
		ID:             didStr,
		Type:           "driver",
		AnonymizedName: anonName,
	}, nil
}

// AnonymizeUser anonimiza a conta de um usuário vinculado à empresa ativa, desativa o acesso,
// apaga e-mail, telefone, perfil de motorista (CNH e documento), tokens e memberships, preserva
// checklists/O.S./não conformidades apontando para a pessoa anonimizada e encerra as sessões.
func (s *Service) AnonymizeUser(ctx context.Context, scope kxdb.Scope, userID, confirmName, ip string) (AnonymizeResult, error) {
	uidStr, err := parseID(userID)
	if err != nil {
		return AnonymizeResult{}, err
	}
	uid, err := uuid.Parse(uidStr)
	if err != nil {
		return AnonymizeResult{}, ErrNotFound
	}
	if uid == scope.UserID {
		return AnonymizeResult{}, friendly("Você não pode anonimizar a própria conta por aqui.")
	}
	anonName := AnonymizedPersonName(uid)

	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var linked bool
		if err := tx.QueryRow(ctx, `
			select exists (
				select 1 from memberships where user_id = $1::uuid and tenant_id = $2::uuid
			) or exists (
				select 1 from auth_tokens where user_id = $1::uuid and tenant_id = $2::uuid and kind = 'invite' and used_at is null
			)`,
			uidStr, scope.TenantID.String(),
		).Scan(&linked); err != nil {
			return err
		}
		if !linked {
			return ErrNotFound
		}

		// Ajusta app.user_id na transação para alcançar users, auth_tokens, refresh_tokens e devices do titular sob RLS.
		if _, err := tx.Exec(ctx, "select set_config('app.user_id', $1, true)", uidStr); err != nil {
			return err
		}

		var outside bool
		if err := tx.QueryRow(ctx, `select user_has_access_outside_tenant($1::uuid, $2::uuid)`, uidStr, scope.TenantID.String()).Scan(&outside); err != nil {
			return err
		}
		if outside {
			return friendly("Esta pessoa também tem acesso a outra empresa. A anonimização da conta precisa ser pedida ao responsável pela plataforma.")
		}
		var currentName string
		if err := tx.QueryRow(ctx, `select name from users where id = $1::uuid for update`, uidStr).Scan(&currentName); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if IsAnonymizedPersonName(currentName) {
			return friendly("Este usuário já foi anonimizado.")
		}
		if trimmed := strings.TrimSpace(confirmName); trimmed == "" {
			return friendly("Digite o nome da pessoa para confirmar.")
		} else if !strings.EqualFold(trimmed, strings.TrimSpace(currentName)) {
			return friendly("O nome digitado não confere com o cadastro do usuário.")
		}

		// Registra a trilha antes de remover memberships para que a política users_scope continue
		// liberando a leitura do nome anonimizado nos vínculos operacionais da empresa.
		if err := insertOpsAuditTx(ctx, tx, scope.TenantID, scope.UserID, "user", uid, ip); err != nil {
			return err
		}

		if _, err := tx.Exec(ctx, `
			update users
			   set name = $2,
			       email = '',
			       phone = null,
			       auth = '{}'::jsonb,
			       status = 'suspended',
			       updated_at = now()
			 where id = $1::uuid`,
			uidStr, anonName,
		); err != nil {
			return mapWriteError(err)
		}

		if _, err := tx.Exec(ctx, `delete from driver_profiles where user_id = $1::uuid and tenant_id = $2::uuid`, uidStr, scope.TenantID.String()); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from user_template_access where user_id = $1::uuid and tenant_id = $2::uuid`, uidStr, scope.TenantID.String()); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from auth_tokens where user_id = $1::uuid`, uidStr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from refresh_tokens where user_id = $1::uuid`, uidStr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `update devices set push_token = null, updated_at = now() where user_id = $1::uuid`, uidStr); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `delete from memberships where user_id = $1::uuid`, uidStr); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return AnonymizeResult{}, err
	}

	if s.sessions != nil {
		_ = s.sessions.InvalidateSessions(ctx, uid)
	}
	return AnonymizeResult{
		ID:             uidStr,
		Type:           "user",
		AnonymizedName: anonName,
	}, nil
}

// AnonymizeChecklistResponder anonimiza os dados de quem respondeu um checklist por link
// (nome, e-mail e telefone em checklists.metadata.link.responder e recipient_email em form_links).
func (s *Service) AnonymizeChecklistResponder(ctx context.Context, scope kxdb.Scope, checklistID, confirmName, ip string) (AnonymizeResult, error) {
	cidStr, err := parseID(checklistID)
	if err != nil {
		return AnonymizeResult{}, err
	}
	cid, err := uuid.Parse(cidStr)
	if err != nil {
		return AnonymizeResult{}, ErrNotFound
	}
	var anonName string
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var txErr error
		anonName, txErr = AnonymizeLinkResponderTx(ctx, tx, scope.TenantID, scope.UserID, cid, confirmName, ip)
		if txErr != nil {
			return txErr
		}
		return nil
	})
	if err != nil {
		return AnonymizeResult{}, err
	}
	return AnonymizeResult{
		ID:             cidStr,
		Type:           "link_responder",
		AnonymizedName: anonName,
	}, nil
}

func decodeOptionalAnonymizeRequest(w http.ResponseWriter, r *http.Request) (AnonymizeRequest, bool) {
	var in AnonymizeRequest
	if r.Body == nil || r.Body == http.NoBody || r.ContentLength == 0 {
		return in, true
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&in); err != nil {
		if errors.Is(err, io.EOF) {
			return in, true
		}
		writeError(w, http.StatusBadRequest, "ops: JSON inválido")
		return AnonymizeRequest{}, false
	}
	return in, true
}

func (a *API) anonymizeDriver(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	in, ok := decodeOptionalAnonymizeRequest(w, r)
	if !ok {
		return
	}
	out, err := a.svc.AnonymizeDriver(r.Context(), p.Scope, chi.URLParam(r, "id"), in.ConfirmName, clientIPForAudit(r))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) anonymizeUser(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	in, ok := decodeOptionalAnonymizeRequest(w, r)
	if !ok {
		return
	}
	out, err := a.svc.AnonymizeUser(r.Context(), p.Scope, chi.URLParam(r, "id"), in.ConfirmName, clientIPForAudit(r))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}

func (a *API) anonymizeChecklistResponder(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}
	in, ok := decodeOptionalAnonymizeRequest(w, r)
	if !ok {
		return
	}
	out, err := a.svc.AnonymizeChecklistResponder(r.Context(), p.Scope, chi.URLParam(r, "id"), in.ConfirmName, clientIPForAudit(r))
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
