package ops

// workshop_chat_feedback.go — conversa entre a oficina (pelo link) e a equipe (pela O.S.), avaliação da
// oficina e contatos da oficina (e-mails e WhatsApp).
//
// Conversa: service_order_chat ganhou "audience" (0053). Mensagem com audience 'internal' (padrão, e é o
// que o comentário do cartão sempre foi) NUNCA vai para a oficina. A equipe só escreve para a oficina
// com visible_to_workshop=true. A oficina nunca vê o nome de quem da equipe respondeu.

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// ListWorkshopChat — GET /chat (público): só mensagens para a oficina.
func (s *Service) ListWorkshopChat(ctx context.Context, token string) ([]WorkshopPublicMessage, error) {
	out := []WorkshopPublicMessage{}
	err := s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, _ kxdb.Scope) error {
		rows, err := tx.Query(ctx, `select id::text, from_workshop, text, created_at from service_order_chat
		                             where service_order_id = $1::uuid and audience = 'workshop' order by created_at, id`, l.OrderID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m WorkshopPublicMessage
			var fromW bool
			var at time.Time
			if err := rows.Scan(&m.ID, &fromW, &m.Text, &at); err != nil {
				return err
			}
			m.From = "team"
			if fromW {
				m.From = "workshop"
			}
			m.CreatedAt = at.UTC().Format(time.RFC3339)
			out = append(out, m)
		}
		return rows.Err()
	})
	return out, err
}

// PostWorkshopMessage — POST /chat (público): a oficina escreve para a equipe.
func (s *Service) PostWorkshopMessage(ctx context.Context, token, text string) (WorkshopPublicMessage, error) {
	text, err := cleanText(text, "a mensagem", wsMaxChatText, true)
	if err != nil {
		return WorkshopPublicMessage{}, err
	}
	var out WorkshopPublicMessage
	err = s.withWorkshopLink(ctx, token, func(tx pgx.Tx, l wsLink, scope kxdb.Scope) error {
		if _, err := lockWorkshopOrder(ctx, tx, l.OrderID); err != nil {
			return err
		}
		var sent int
		if err := tx.QueryRow(ctx, `select count(*)::int from service_order_chat where service_order_id = $1::uuid and from_workshop`, l.OrderID).Scan(&sent); err != nil {
			return err
		}
		if sent >= wsMaxWorkshopMessages {
			return friendly("Esta conversa chegou ao limite de mensagens. Fale com a equipe por outro canal.")
		}
		var name string
		if err := tx.QueryRow(ctx, `select coalesce(sc.name, 'Oficina') from service_orders o left join service_centers sc on sc.id = o.workshop_id where o.id = $1::uuid`, l.OrderID).Scan(&name); err != nil {
			return err
		}
		var at time.Time
		if err := tx.QueryRow(ctx, `
			insert into service_order_chat (tenant_id, service_order_id, sender, role, text, audience, from_workshop)
			values ($1::uuid, $2::uuid, $3, 'Oficina', $4, 'workshop', true) returning id::text, created_at`,
			scope.TenantID.String(), l.OrderID, name, text).Scan(&out.ID, &at); err != nil {
			return mapWriteError(err)
		}
		out.From, out.Text, out.CreatedAt = "workshop", text, at.UTC().Format(time.RFC3339)
		return nil
	})
	return out, err
}

// PostWorkshopChatInternal — POST /service-orders/{id}/chat: a equipe escreve na O.S. Sem
// visible_to_workshop a mensagem é interna e a oficina nunca a vê.
func (s *Service) PostWorkshopChatInternal(ctx context.Context, scope kxdb.Scope, orderID, text string, visible bool) (WorkshopChatMessage, error) {
	id, err := parseID(orderID)
	if err != nil {
		return WorkshopChatMessage{}, err
	}
	text, err = cleanText(text, "a mensagem", wsMaxChatText, true)
	if err != nil {
		return WorkshopChatMessage{}, err
	}
	audience := "internal"
	if visible {
		audience = "workshop"
	}
	var out WorkshopChatMessage
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		step, err := lockWorkshopOrder(ctx, tx, id)
		if err != nil {
			return err
		}
		if visible && step == "cancelled" {
			return friendly("Esta O.S. foi cancelada: a oficina não recebe mais mensagens.")
		}
		author := "Equipe"
		var name string
		if err := tx.QueryRow(ctx, `select name from users where id = $1::uuid`, scope.UserID.String()).Scan(&name); err == nil && strings.TrimSpace(name) != "" {
			author = name
		}
		var at time.Time
		if err := tx.QueryRow(ctx, `
			insert into service_order_chat (tenant_id, service_order_id, sender, role, text, audience, from_workshop)
			values ($1::uuid, $2::uuid, $3, 'Equipe', $4, $5, false) returning id::text, created_at`,
			scope.TenantID.String(), id, author, text, audience).Scan(&out.ID, &at); err != nil {
			return mapWriteError(err)
		}
		out.Sender, out.Role, out.Text, out.VisibleToWorkshop, out.CreatedAt = author, "Equipe", text, visible, at.UTC().Format(time.RFC3339)
		return nil
	})
	return out, err
}

// ListWorkshopChatInternal — GET /service-orders/{id}/chat: todas as mensagens, com a marca de quem vê.
func (s *Service) ListWorkshopChatInternal(ctx context.Context, scope kxdb.Scope, orderID string) ([]WorkshopChatMessage, error) {
	id, err := parseID(orderID)
	if err != nil {
		return nil, err
	}
	out := []WorkshopChatMessage{}
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var ok bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from service_orders where id = $1::uuid)`, id).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return ErrNotFound
		}
		rows, err := tx.Query(ctx, `select id::text, sender, role, text, audience, from_workshop, created_at
		                              from service_order_chat where service_order_id = $1::uuid order by created_at, id`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m WorkshopChatMessage
			var aud string
			var at time.Time
			if err := rows.Scan(&m.ID, &m.Sender, &m.Role, &m.Text, &aud, &m.FromWorkshop, &at); err != nil {
				return err
			}
			m.VisibleToWorkshop, m.CreatedAt = aud == "workshop", at.UTC().Format(time.RFC3339)
			out = append(out, m)
		}
		return rows.Err()
	})
	return out, err
}

// ---------------------------------------------------------------------------------
// Avaliação

// WorkshopRating é a nota da oficina: a média das avaliações reais.
type WorkshopRating struct {
	Average float64 `json:"average"`
	Count   int     `json:"count"`
}

// WorkshopFeedbackResult é a resposta de POST /service-orders/{id}/workshop-feedback.
type WorkshopFeedbackResult struct {
	Feedback WorkshopFeedbackView `json:"feedback"`
	Rating   WorkshopRating       `json:"workshop_rating"`
}

func centerRating(ctx context.Context, tx pgx.Tx, centerID string) (WorkshopRating, error) {
	var r WorkshopRating
	err := tx.QueryRow(ctx, `select coalesce(round(avg(stars)::numeric, 1), 0)::float8, count(*)::int from service_center_feedback where service_center_id = $1::uuid`, centerID).Scan(&r.Average, &r.Count)
	return r, err
}

// RateWorkshop — COMO FOI O SERVIÇO?: o gestor avalia a oficina depois da O.S. finalizada (uma
// avaliação por O.S.; avaliar de novo substitui).
func (s *Service) RateWorkshop(ctx context.Context, scope kxdb.Scope, orderID string, stars int, comment string) (WorkshopFeedbackResult, error) {
	id, err := parseID(orderID)
	if err != nil {
		return WorkshopFeedbackResult{}, err
	}
	if stars < 1 || stars > 5 {
		return WorkshopFeedbackResult{}, friendly("Escolha de 1 a 5 estrelas.")
	}
	comment, err = cleanText(comment, "o comentário", wsMaxLongText, false)
	if err != nil {
		return WorkshopFeedbackResult{}, err
	}
	var out WorkshopFeedbackResult
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if _, err := lockWorkshopOrder(ctx, tx, id); err != nil {
			return err
		}
		var center *string
		var phase *string
		if err := tx.QueryRow(ctx, `select o.workshop_id::text, w.phase from service_orders o left join service_order_workshop w on w.service_order_id = o.id where o.id = $1::uuid`, id).Scan(&center, &phase); err != nil {
			return err
		}
		if center == nil {
			return friendly("Esta O.S. não tem oficina para avaliar.")
		}
		if phase == nil || *phase != phaseCompleted {
			return friendly("A avaliação fica disponível depois que a oficina finalizar os serviços.")
		}
		var at time.Time
		if err := tx.QueryRow(ctx, `
			insert into service_center_feedback (tenant_id, service_order_id, service_center_id, stars, comment, created_by)
			values ($1::uuid, $2::uuid, $3::uuid, $4, nullif($5,''), (select x.id from users x where x.id = $6::uuid))
			on conflict (service_order_id) do update set stars = excluded.stars, comment = excluded.comment, created_by = excluded.created_by, updated_at = now()
			returning updated_at`, scope.TenantID.String(), id, *center, stars, comment, scope.UserID.String()).Scan(&at); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, scope, id, "", "workshop_feedback", "", "", "Oficina avaliada com "+string(rune('0'+stars))+" estrela(s)"); err != nil {
			return err
		}
		out.Feedback = WorkshopFeedbackView{Stars: stars, Comment: comment, CreatedAt: at.UTC().Format(time.RFC3339)}
		out.Rating, err = centerRating(ctx, tx, *center)
		return err
	})
	return out, err
}

// ---------------------------------------------------------------------------------
// Contatos da oficina

// WorkshopCenter é a oficina com os contatos e a nota real.
type WorkshopCenter struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	CNPJ          string   `json:"cnpj"`
	City          string   `json:"city"`
	State         string   `json:"state"`
	Phone         string   `json:"phone"`
	WhatsApp      string   `json:"whatsapp"`
	ContactEmails []string `json:"contact_emails"`
	Segments      []string `json:"segments"`
	Homologated   bool     `json:"homologated"`
	Rating        float64  `json:"rating"` // média das avaliações; 0 sem avaliações
	RatingCount   int      `json:"rating_count"`
}

func loadWorkshopCenter(ctx context.Context, tx pgx.Tx, id string) (WorkshopCenter, error) {
	var c WorkshopCenter
	err := tx.QueryRow(ctx, `select id::text, name, cnpj, city, state, phone, whatsapp, contact_emails, segments, homologated from service_centers where id = $1::uuid`, id).
		Scan(&c.ID, &c.Name, &c.CNPJ, &c.City, &c.State, &c.Phone, &c.WhatsApp, &c.ContactEmails, &c.Segments, &c.Homologated)
	if errors.Is(err, pgx.ErrNoRows) {
		return c, ErrNotFound
	}
	if err != nil {
		return c, err
	}
	if c.ContactEmails == nil {
		c.ContactEmails = []string{}
	}
	if c.Segments == nil {
		c.Segments = []string{}
	}
	r, err := centerRating(ctx, tx, id)
	c.Rating, c.RatingCount = r.Average, r.Count
	return c, err
}

// GetWorkshopCenter — GET /service-centers/{id}.
func (s *Service) GetWorkshopCenter(ctx context.Context, scope kxdb.Scope, id string) (WorkshopCenter, error) {
	cid, err := parseID(id)
	if err != nil {
		return WorkshopCenter{}, err
	}
	var out WorkshopCenter
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = loadWorkshopCenter(ctx, tx, cid)
		return err
	})
	return out, err
}

var whatsappRe = regexp.MustCompile(`^[0-9+()\- ]{8,30}$`)

// PatchWorkshopCenter — PATCH /service-centers/{id}: contact_emails (até 5) e whatsapp ("" limpa).
func (s *Service) PatchWorkshopCenter(ctx context.Context, scope kxdb.Scope, id string, patch map[string]json.RawMessage) (WorkshopCenter, error) {
	cid, err := parseID(id)
	if err != nil {
		return WorkshopCenter{}, err
	}
	for k := range patch {
		if k != "contact_emails" && k != "whatsapp" {
			return WorkshopCenter{}, friendly("Campo não reconhecido: " + k + ".")
		}
	}
	if len(patch) == 0 {
		return WorkshopCenter{}, friendly("Informe ao menos um campo para alterar.")
	}
	var emails *[]string
	var whats *string
	if raw, ok := patch["contact_emails"]; ok {
		var list []string
		if err := json.Unmarshal(raw, &list); err != nil {
			return WorkshopCenter{}, friendly("Os e-mails de contato devem ser uma lista.")
		}
		if list, err = normalizeEmails(list); err != nil {
			return WorkshopCenter{}, err
		}
		emails = &list
	}
	if raw, ok := patch["whatsapp"]; ok {
		var w string
		if err := json.Unmarshal(raw, &w); err != nil {
			return WorkshopCenter{}, friendly("WhatsApp inválido.")
		}
		w = strings.TrimSpace(w)
		if w != "" && !whatsappRe.MatchString(w) {
			return WorkshopCenter{}, friendly("WhatsApp inválido. Use só números, +, parênteses, espaço e hífen.")
		}
		whats = &w
	}
	var out WorkshopCenter
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if emails != nil {
			if _, err := tx.Exec(ctx, `update service_centers set contact_emails = $2, updated_at = now() where id = $1::uuid`, cid, *emails); err != nil {
				return mapWriteError(err)
			}
		}
		if whats != nil {
			if _, err := tx.Exec(ctx, `update service_centers set whatsapp = $2, updated_at = now() where id = $1::uuid`, cid, *whats); err != nil {
				return mapWriteError(err)
			}
		}
		out, err = loadWorkshopCenter(ctx, tx, cid)
		return err
	})
	return out, err
}
