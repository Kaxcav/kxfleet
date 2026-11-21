package ops

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
	kxdb "kxfleet/api/internal/platform/db"
)

// board_items.go — o que se faz num cartão além de mover: etiquetas, data de entrega, tarefas,
// comentários com menção, adicionar cartão por placa/chassi. Tudo de O.S. (cartão "os:<id>");
// cartão de não conformidade sem O.S. não tem nada disso.

func cardOrderID(cardID string) (string, error) {
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return "", friendly("Abra uma O.S. para esta não conformidade antes de usar este recurso.")
		}
		if strings.HasPrefix(cardID, "asset:") {
			return "", friendly("Detalhe a O.S. deste ativo antes de usar este recurso.")
		}
		return "", ErrNotFound
	}
	return parseID(osID)
}

// lockOrder trava a O.S. (a RLS garante que é da empresa; outra empresa = não encontrada).
func lockOrder(ctx context.Context, tx pgx.Tx, osID string) error {
	var id string
	if err := tx.QueryRow(ctx, `select id::text from service_orders where id = $1::uuid for update`, osID).Scan(&id); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return mapWriteError(err)
	}
	return nil
}

// ---------------------------------------------------------------------------------
// Etiquetas

func validLabel(name, color string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", friendly("Informe o nome da etiqueta.")
	}
	if len([]rune(name)) > 40 {
		return "", friendly("O nome da etiqueta pode ter no máximo 40 caracteres.")
	}
	if !hexColor.MatchString(color) {
		return "", friendly("Escolha uma cor válida para a etiqueta.")
	}
	return name, nil
}

func labelWriteError(err error) error {
	if err != nil && strings.Contains(err.Error(), "board_labels_tenant_name_idx") {
		return friendly("Já existe uma etiqueta com esse nome.")
	}
	return mapWriteError(err)
}

func (s *Service) CreateLabel(ctx context.Context, scope kxdb.Scope, name, color string) (BoardLabel, error) {
	name, err := validLabel(name, color)
	if err != nil {
		return BoardLabel{}, err
	}
	var l BoardLabel
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `insert into board_labels (tenant_id, name, color) values ($1::uuid, $2, $3) returning id::text, name, color`,
			scope.TenantID.String(), name, color).Scan(&l.ID, &l.Name, &l.Color)
	})
	return l, labelWriteError(err)
}

func (s *Service) UpdateLabel(ctx context.Context, scope kxdb.Scope, id string, name, color *string) (BoardLabel, error) {
	id, err := parseID(id)
	if err != nil {
		return BoardLabel{}, err
	}
	var l BoardLabel
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `select id::text, name, color from board_labels where id = $1::uuid for update`, id).Scan(&l.ID, &l.Name, &l.Color); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		if name != nil {
			l.Name = *name
		}
		if color != nil {
			l.Color = *color
		}
		clean, err := validLabel(l.Name, l.Color)
		if err != nil {
			return err
		}
		l.Name = clean
		_, err = tx.Exec(ctx, `update board_labels set name = $2, color = $3 where id = $1::uuid`, id, l.Name, l.Color)
		return err
	})
	if err != nil {
		var fe friendlyError
		if errors.As(err, &fe) || errors.Is(err, ErrNotFound) {
			return BoardLabel{}, err
		}
		return BoardLabel{}, labelWriteError(err)
	}
	return l, nil
}

func (s *Service) DeleteLabel(ctx context.Context, scope kxdb.Scope, id string) error {
	id, err := parseID(id)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from board_labels where id = $1::uuid`, id)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// ---------------------------------------------------------------------------------
// Data de entrega e etiquetas do cartão

// CardPatch é o corpo do PATCH do cartão. DeliveryAt: ausente = não mexe, nulo = limpa.
type CardPatch struct {
	DeliveryAt optString `json:"delivery_at"`
	LabelIDs   *[]string `json:"label_ids"`
}

type optString struct {
	Set bool
	Val *string
}

func (o *optString) UnmarshalJSON(b []byte) error {
	o.Set = true
	if string(b) == "null" {
		return nil
	}
	var v string
	if err := json.Unmarshal(b, &v); err != nil {
		return err
	}
	o.Val = &v
	return nil
}

func (s *Service) PatchBoardCard(ctx context.Context, scope kxdb.Scope, cardID string, p CardPatch) (BoardCard, error) {
	osID, err := cardOrderID(cardID)
	if err != nil {
		return BoardCard{}, err
	}
	var due *time.Time
	if p.DeliveryAt.Set && p.DeliveryAt.Val != nil {
		t, err := time.Parse(time.RFC3339, strings.TrimSpace(*p.DeliveryAt.Val))
		if err != nil {
			return BoardCard{}, friendly("Data de entrega inválida.")
		}
		due = &t
	}
	var labelIDs []string
	if p.LabelIDs != nil {
		seen := map[string]bool{}
		for _, raw := range *p.LabelIDs {
			id, err := uuid.Parse(strings.TrimSpace(raw))
			if err != nil {
				return BoardCard{}, friendly("Etiqueta inválida.")
			}
			if !seen[id.String()] {
				seen[id.String()] = true
				labelIDs = append(labelIDs, id.String())
			}
		}
	}
	var out BoardCard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		if err := lockOrder(ctx, tx, osID); err != nil {
			return err
		}
		if p.DeliveryAt.Set {
			if _, err := tx.Exec(ctx, `update service_orders set delivery_at = $2, updated_at = now() where id = $1::uuid`, osID, due); err != nil {
				return err
			}
		}
		if p.LabelIDs != nil {
			if len(labelIDs) > 0 {
				var n int
				if err := tx.QueryRow(ctx, `select count(*)::int from board_labels where id::text = any($1::text[])`, labelIDs).Scan(&n); err != nil {
					return err
				}
				if n != len(labelIDs) {
					return friendly("Etiqueta não encontrada.")
				}
			}
			if _, err := tx.Exec(ctx, `delete from service_order_labels where service_order_id = $1::uuid and not (label_id::text = any($2::text[]))`, osID, labelIDs); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `
				insert into service_order_labels (tenant_id, service_order_id, label_id)
				select $1::uuid, $2::uuid, l::uuid from unnest($3::text[]) l
				on conflict do nothing`, scope.TenantID.String(), osID, labelIDs); err != nil {
				return err
			}
		}
		extras, err := loadCardExtras(ctx, tx, []string{osID})
		if err != nil {
			return err
		}
		out, err = loadOneCard(ctx, tx, stagesForOrder(boards, extras[osID]), osID)
		return err
	})
	return out, err
}

// ---------------------------------------------------------------------------------
// Tarefas

func scanTask(row pgx.Row, now time.Time) (BoardTask, error) {
	var t BoardTask
	var due *time.Time
	if err := row.Scan(&t.ID, &t.Title, &t.Done, &due); err != nil {
		return BoardTask{}, err
	}
	if due != nil {
		t.DueAt = due.UTC().Format(time.RFC3339)
		t.Overdue = !t.Done && now.After(*due)
	}
	return t, nil
}

func (s *Service) AddCardTask(ctx context.Context, scope kxdb.Scope, cardID, title, dueAt string) (BoardTask, error) {
	osID, err := cardOrderID(cardID)
	if err != nil {
		return BoardTask{}, err
	}
	title = strings.TrimSpace(title)
	if title == "" {
		return BoardTask{}, friendly("Escreva o que precisa ser feito.")
	}
	if len([]rune(title)) > 200 {
		return BoardTask{}, friendly("A tarefa pode ter no máximo 200 caracteres.")
	}
	var due *time.Time
	if strings.TrimSpace(dueAt) != "" {
		t, err := time.Parse(time.RFC3339, strings.TrimSpace(dueAt))
		if err != nil {
			return BoardTask{}, friendly("Prazo da tarefa inválido.")
		}
		due = &t
	}
	var out BoardTask
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := lockOrder(ctx, tx, osID); err != nil {
			return err
		}
		out, err = scanTask(tx.QueryRow(ctx, `
			insert into service_order_tasks (tenant_id, service_order_id, title, due_at, created_by)
			values ($1::uuid, $2::uuid, $3, $4, $5::uuid)
			returning id::text, title, done, due_at`,
			scope.TenantID.String(), osID, title, due, nilIfBlankUser(ctx, tx, scope)), time.Now())
		return err
	})
	return out, err
}

// ToggleCardTask marca ou desmarca a tarefa como feita.
func (s *Service) ToggleCardTask(ctx context.Context, scope kxdb.Scope, cardID, taskID string) (BoardTask, error) {
	osID, err := cardOrderID(cardID)
	if err != nil {
		return BoardTask{}, err
	}
	tid, err := parseID(taskID)
	if err != nil {
		return BoardTask{}, err
	}
	var out BoardTask
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		out, err = scanTask(tx.QueryRow(ctx, `
			update service_order_tasks
			   set done = not done,
			       done_at = case when not done then now() else null end,
			       done_by = case when not done then $3::uuid else null end
			 where id = $1::uuid and service_order_id = $2::uuid
			returning id::text, title, done, due_at`, tid, osID, nilIfBlankUser(ctx, tx, scope)), time.Now())
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		return err
	})
	return out, err
}

func (s *Service) DeleteCardTask(ctx context.Context, scope kxdb.Scope, cardID, taskID string) error {
	osID, err := cardOrderID(cardID)
	if err != nil {
		return err
	}
	tid, err := parseID(taskID)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from service_order_tasks where id = $1::uuid and service_order_id = $2::uuid`, tid, osID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// ---------------------------------------------------------------------------------
// Comentários com menção

// AddCardComment é a forma antiga (sem menções gravadas).
func (s *Service) AddCardComment(ctx context.Context, scope kxdb.Scope, cardID, body string) (KanbanComment, error) {
	return s.AddBoardComment(ctx, scope, cardID, body, nil)
}

// AddBoardComment grava o comentário no chat da O.S., grava quem foi citado e avisa cada pessoa
// citada (notificação no aplicativo e push), na mesma transação. Quem foi citado precisa ser
// usuário ativo da empresa; citar a si mesmo é permitido e não gera aviso.
func (s *Service) AddBoardComment(ctx context.Context, scope kxdb.Scope, cardID, body string, mentionIDs []string) (KanbanComment, error) {
	if strings.TrimSpace(body) == "" {
		return KanbanComment{}, friendly("Escreva o comentário.")
	}
	osID, ok := strings.CutPrefix(cardID, "os:")
	if !ok {
		if strings.HasPrefix(cardID, "nc:") {
			return KanbanComment{}, friendly("Comentários ficam disponíveis em cards com O.S. aberta.")
		}
		return KanbanComment{}, ErrNotFound
	}
	if _, err := parseID(osID); err != nil {
		return KanbanComment{}, err
	}
	var mentions []string
	seen := map[string]bool{}
	for _, raw := range mentionIDs {
		id, err := uuid.Parse(strings.TrimSpace(raw))
		if err != nil {
			return KanbanComment{}, friendly("A pessoa citada precisa ser um usuário ativo desta empresa.")
		}
		if !seen[id.String()] {
			seen[id.String()] = true
			mentions = append(mentions, id.String())
		}
	}
	var out KanbanComment
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var code, plate string
		if err := tx.QueryRow(ctx, `select o.code, coalesce(v.plate, '') from service_orders o left join vehicles v on v.id = o.vehicle_id where o.id = $1::uuid`, osID).Scan(&code, &plate); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return err
		}
		for _, id := range mentions {
			if err := requireActiveMember(ctx, tx, scope, id, "A pessoa citada"); err != nil {
				return err
			}
		}
		author := "Operador"
		var name string
		if err := tx.QueryRow(ctx, `select name from users where id = $1`, scope.UserID).Scan(&name); err == nil && strings.TrimSpace(name) != "" {
			author = name
		}
		var id string
		var createdAt time.Time
		if err := tx.QueryRow(ctx, `
			insert into service_order_chat (tenant_id, service_order_id, sender, role, text)
			values ($1::uuid, $2::uuid, $3, 'Operador', $4)
			returning id::text, created_at`,
			scope.TenantID.String(), osID, author, body).Scan(&id, &createdAt); err != nil {
			return mapWriteError(err)
		}
		out = KanbanComment{ID: id, AuthorName: author, Body: body, Mentions: []string{}, CreatedAt: createdAt.UTC().Format(time.RFC3339)}

		excerpt := strings.TrimSpace(body)
		if r := []rune(excerpt); len(r) > 140 {
			excerpt = string(r[:140]) + "..."
		}
		q := dbgen.New(tx)
		for _, uid := range mentions {
			var uname string
			if err := tx.QueryRow(ctx, `select name from users where id = $1::uuid`, uid).Scan(&uname); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `insert into service_order_chat_mentions (tenant_id, chat_id, user_id) values ($1::uuid, $2::uuid, $3::uuid)`,
				scope.TenantID.String(), id, uid); err != nil {
				return mapWriteError(err)
			}
			out.Mentions = append(out.Mentions, uname)
			sort.Slice(out.Mentions, func(i, j int) bool { return strings.ToLower(out.Mentions[i]) < strings.ToLower(out.Mentions[j]) })
			if scope.UserID != uuid.Nil && uid == scope.UserID.String() {
				continue
			}
			payload, err := json.Marshal(map[string]any{
				"kind": "mention", "title": author + " mencionou você em um comentário", "reason": excerpt,
				"service_order_id": osID, "work_order_code": code, "vehicle_plate": plate, "card_id": "os:" + osID,
			})
			if err != nil {
				return err
			}
			target := uuid.MustParse(uid)
			for _, channel := range []string{"inapp", "push"} {
				if _, err := q.EnqueueNotification(ctx, dbgen.EnqueueNotificationParams{
					TenantID: scope.TenantID, UserID: &target, Channel: channel, Payload: payload,
				}); err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		return KanbanComment{}, err
	}
	return out, nil
}

// ---------------------------------------------------------------------------------
// Adicionar cartão por placa ou chassi

// BoardAsset é um ativo encontrado na busca do "Adicionar card".
type BoardAsset struct {
	ID          string `json:"id"`
	Plate       string `json:"plate"`
	Description string `json:"description"`
	UnitName    string `json:"unit_name"`
}

// SearchBoardAssets procura ativos por placa, modelo, número de frota ou chassi (o chassi só existe
// no cadastro quando foi guardado nos dados extras do ativo). Com boardID informado, exclui só os
// ativos que já estão naquele quadro (cartão de ativo ou O.S. em aberto numa etapa dele); sem
// boardID, mantém o comportamento geral (ativos sem O.S. em aberto).
func (s *Service) SearchBoardAssets(ctx context.Context, scope kxdb.Scope, q string, boardID ...string) ([]BoardAsset, error) {
	q = strings.TrimSpace(q)
	if len([]rune(q)) < 2 {
		return nil, friendly("Digite ao menos 2 caracteres.")
	}
	targetBoard := ""
	if len(boardID) > 0 {
		targetBoard = strings.TrimSpace(boardID[0])
	}
	esc := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	like := "%" + esc + "%"
	var norm strings.Builder
	for _, r := range strings.ToUpper(q) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			norm.WriteRune(r)
		}
	}
	normLike := "%" + norm.String() + "%"
	out := []BoardAsset{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var rows pgx.Rows
		var err error
		if targetBoard != "" {
			boards, bErr := ensureBoards(ctx, tx, scope)
			if bErr != nil {
				return bErr
			}
			bi, ok := boardByID(boards, targetBoard)
			if !ok {
				return ErrNotFound
			}
			rows, err = tx.Query(ctx, `
				select v.id::text, v.plate, trim(coalesce(v.brand, '') || ' ' || coalesce(v.model, '')), coalesce(u.name, '')
				  from vehicles v left join units u on u.id = v.unit_id
				 where v.status <> 'inactive'
				   and (v.plate ilike $1 or coalesce(v.model, '') ilike $1 or coalesce(v.brand, '') ilike $1
				        or coalesce(v.fleet_number, '') ilike $1
				        or coalesce(v.metadata->>'chassis', '') ilike $1 or coalesce(v.metadata->>'chassi', '') ilike $1
				        or coalesce(v.metadata->>'vin', '') ilike $1
				        or ($2 <> '%%' and regexp_replace(upper(v.plate), '[^A-Z0-9]', '', 'g') like $2))
				   and not exists (select 1 from board_asset_cards a where a.vehicle_id = v.id and a.board_id = $3::uuid)
				   and not exists (select 1 from service_orders o join board_stages s on s.id = o.stage_id
				                    where o.vehicle_id = v.id and o.step not in ('completed', 'cancelled') and s.board_id = $3::uuid)
				 order by v.plate limit 20`, like, normLike, boards[bi].ID)
		} else {
			rows, err = tx.Query(ctx, `
				select v.id::text, v.plate, trim(coalesce(v.brand, '') || ' ' || coalesce(v.model, '')), coalesce(u.name, '')
				  from vehicles v left join units u on u.id = v.unit_id
				 where v.status <> 'inactive'
				   and (v.plate ilike $1 or coalesce(v.model, '') ilike $1 or coalesce(v.brand, '') ilike $1
				        or coalesce(v.fleet_number, '') ilike $1
				        or coalesce(v.metadata->>'chassis', '') ilike $1 or coalesce(v.metadata->>'chassi', '') ilike $1
				        or coalesce(v.metadata->>'vin', '') ilike $1
				        or ($2 <> '%%' and regexp_replace(upper(v.plate), '[^A-Z0-9]', '', 'g') like $2))
				   and not exists (select 1 from service_orders o where o.vehicle_id = v.id and o.step not in ('completed', 'cancelled'))
				 order by v.plate limit 20`, like, normLike)
		}
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a BoardAsset
			if err := rows.Scan(&a.ID, &a.Plate, &a.Description, &a.UnitName); err != nil {
				return err
			}
			out = append(out, a)
		}
		return rows.Err()
	})
	return out, err
}

func vehicleInBoardTx(ctx context.Context, tx pgx.Tx, vehicleID, boardID string) (bool, error) {
	var inBoard bool
	err := tx.QueryRow(ctx, `
		select exists (
			select 1 from board_asset_cards a
			 where a.vehicle_id = $1::uuid and a.board_id = $2::uuid
		) or exists (
			select 1 from service_orders o
			  join board_stages s on s.id = o.stage_id
			 where o.vehicle_id = $1::uuid
			   and o.step not in ('completed', 'cancelled')
			   and s.board_id = $2::uuid
		)`, vehicleID, boardID).Scan(&inBoard)
	return inBoard, err
}

// AddBoardCard cria um cartão de ativo no processo (sem abrir O.S. na hora). Sem stageID, o ativo
// entra na primeira etapa do quadro (menor posição). Aceita boardID e stageID opcionais.
func (s *Service) AddBoardCard(ctx context.Context, scope kxdb.Scope, vehicleID string, boardAndStage ...string) (BoardCard, error) {
	vid, err := parseID(vehicleID)
	if err != nil {
		return BoardCard{}, friendly("Escolha o ativo.")
	}
	targetBoard := ""
	if len(boardAndStage) > 0 {
		targetBoard = boardAndStage[0]
	}
	targetStage := ""
	if len(boardAndStage) > 1 {
		targetStage = strings.TrimSpace(boardAndStage[1])
	}
	var out BoardCard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, ok := boardByID(boards, targetBoard)
		if !ok {
			return ErrNotFound
		}
		board := boards[bi]
		if board.Kind == "preventive" {
			return friendly("No quadro da preventiva os cartões vêm dos planos de preventiva.")
		}
		if len(board.Columns) == 0 {
			return friendly("Etapa inválida.")
		}
		chosenStage := board.Columns[0]
		if targetStage != "" {
			si, found := stageByID(board.Columns, targetStage)
			if !found {
				return friendly("Etapa inválida.")
			}
			chosenStage = board.Columns[si]
		}
		var locked int
		if err := tx.QueryRow(ctx, `select 1 from board_stages where id = $1::uuid for key share`, chosenStage.ID).Scan(&locked); err != nil {
			return friendly("Etapa inválida.")
		}
		var status string
		if err := tx.QueryRow(ctx, `select status from vehicles where id = $1::uuid for key share`, vid).Scan(&status); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return friendly("Ativo não encontrado.")
			}
			return err
		}
		if status == "inactive" {
			return friendly("Ativo inativo não entra no processo.")
		}
		inBoard, err := vehicleInBoardTx(ctx, tx, vid, board.ID)
		if err != nil {
			return err
		}
		if inBoard {
			return friendly("Este ativo já está neste processo.")
		}
		var cardID string
		if err := tx.QueryRow(ctx, `
			insert into board_asset_cards (tenant_id, board_id, stage_id, vehicle_id, created_by)
			values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid)
			returning id::text`,
			scope.TenantID.String(), board.ID, chosenStage.ID, vid, nilIfBlankUser(ctx, tx, scope),
		).Scan(&cardID); err != nil {
			if strings.Contains(err.Error(), "board_asset_cards_board_id_vehicle_id_key") {
				return friendly("Este ativo já está neste processo.")
			}
			return mapWriteError(err)
		}
		out, err = loadOneAssetCard(ctx, tx, board.Columns, cardID)
		return err
	})
	return out, err
}

// DeleteBoardCard remove do processo um cartão de ativo sem O.S. ("asset:<id>").
func (s *Service) DeleteBoardCard(ctx context.Context, scope kxdb.Scope, cardID string) error {
	if strings.HasPrefix(cardID, "os:") || strings.HasPrefix(cardID, "nc:") {
		return friendly("Só cartões de ativo sem O.S. saem do processo. A O.S. sai do quadro quando é concluída ou cancelada.")
	}
	assetID, ok := strings.CutPrefix(cardID, "asset:")
	if !ok {
		return ErrNotFound
	}
	id, err := parseID(assetID)
	if err != nil {
		return err
	}
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from board_asset_cards where id = $1::uuid`, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}

// DetailBoardCardOS transforma um cartão de ativo ("asset:<id>") em uma O.S. corretiva real na
// mesma etapa em que o cartão está (registrando a mudança de situação no histórico se a etapa não
// for de abertura) e apaga o cartão de ativo, tudo na mesma transação.
func (s *Service) DetailBoardCardOS(ctx context.Context, scope kxdb.Scope, cardID string) (BoardCard, error) {
	assetID, ok := strings.CutPrefix(cardID, "asset:")
	if !ok {
		if strings.HasPrefix(cardID, "os:") || strings.HasPrefix(cardID, "nc:") {
			return BoardCard{}, friendly("Este cartão já tem O.S. ou é uma não conformidade.")
		}
		return BoardCard{}, ErrNotFound
	}
	id, err := parseID(assetID)
	if err != nil {
		return BoardCard{}, err
	}
	var out BoardCard
	err = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		var boardID, stageID, vehicleID, plate, unitID string
		if err := tx.QueryRow(ctx, `
			select a.board_id::text, a.stage_id::text, a.vehicle_id::text,
			       v.plate, coalesce(v.unit_id::text, '')
			  from board_asset_cards a
			  join vehicles v on v.id = a.vehicle_id
			 where a.id = $1::uuid
			   for update of a`, id).Scan(&boardID, &stageID, &vehicleID, &plate, &unitID); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		bi, si, ok := stageInBoards(boards, stageID)
		if !ok {
			return friendly("Etapa inválida.")
		}
		targetCols := boards[bi].Columns
		stage := targetCols[si]
		if stage.Step == "completed" {
			return friendly("Mova o cartão para uma etapa em aberto antes de detalhar a O.S.")
		}
		var openCode string
		err = tx.QueryRow(ctx, `
			select code from service_orders
			 where vehicle_id = $1::uuid and step not in ('completed', 'cancelled')
			 order by created_at, id limit 1`, vehicleID).Scan(&openCode)
		if err == nil {
			return friendly("Este ativo já tem a O.S. " + openCode + " em aberto.")
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return mapWriteError(err)
		}
		var locked int
		if err := tx.QueryRow(ctx, `select 1 from board_stages where id = $1::uuid for key share`, stage.ID).Scan(&locked); err != nil {
			return friendly("Etapa inválida.")
		}
		openStageID := stage.ID
		if stage.Step != "open" {
			openStageID, _ = defaultStageFor(targetCols, "open")
		}
		slaHours, err := validateServiceOrderNumbers(0, 0, 0)
		if err != nil {
			return err
		}
		category := SoftCategoryTx(ctx, tx, "Geral")
		var osID string
		if err := tx.QueryRow(ctx, `
			insert into service_orders
			  (tenant_id, vehicle_id, unit_id, kind, category, title, sla_hours, origin, created_by, stage_id)
			values ($1::uuid, $2::uuid, nullif($3,'')::uuid, 'corrective', $4, $5, $6, 'internal',
			        (select x.id from users x where x.id = $7::uuid), nullif($8,'')::uuid)
			returning id::text`,
			scope.TenantID.String(), vehicleID, unitID, category, "Manutenção do ativo "+plate,
			slaHours, scope.UserID.String(), openStageID,
		).Scan(&osID); err != nil {
			return mapWriteError(err)
		}
		if err := insertHistory(ctx, tx, scope, osID, "", "created", "", "open", "Aberta no site"); err != nil {
			return err
		}
		if openStageID != "" {
			if _, err := tx.Exec(ctx, `update service_order_history set stage_id = $2::uuid where service_order_id = $1::uuid`, osID, openStageID); err != nil {
				return err
			}
		}
		ApplyCategoryRuleSafeTx(ctx, tx, scope, osID)
		if err := emitWorkOrderEvent(ctx, tx, scope, "work_order.created", osID, vehicleID, map[string]any{"origin": "internal"}); err != nil {
			return err
		}
		if stage.Step != "open" {
			if _, err := s.advanceServiceOrderTx(ctx, tx, scope, osID, stage.Step, stage.ID); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `delete from board_asset_cards where id = $1::uuid`, id); err != nil {
			return mapWriteError(err)
		}
		out, err = loadOneCard(ctx, tx, targetCols, osID)
		return err
	})
	return out, err
}

// ---------------------------------------------------------------------------------
// Ações em lote (Adicionar no processo, Mover e Remover do processo)

const maxBoardBatchItems = 500

type BoardAssetBatchSkipped struct {
	VehicleID string `json:"vehicle_id"`
	Plate     string `json:"plate"`
	Reason    string `json:"reason"`
}

type BoardAssetBatchResult struct {
	Added   int                      `json:"added"`
	Skipped []BoardAssetBatchSkipped `json:"skipped"`
}

type BoardCardBatchFailed struct {
	CardID string `json:"card_id"`
	Title  string `json:"title"`
	Reason string `json:"reason"`
}

type BoardCardMoveBatchResult struct {
	Moved  int                    `json:"moved"`
	Failed []BoardCardBatchFailed `json:"failed"`
}

type BoardCardRemoveBatchResult struct {
	Removed int                    `json:"removed"`
	Failed  []BoardCardBatchFailed `json:"failed"`
}

func batchReason(ctx context.Context, err error, notFoundMsg string) string {
	var fe friendlyError
	if errors.As(err, &fe) {
		return fe.msg
	}
	if errors.Is(err, ErrNotFound) {
		return notFoundMsg
	}
	if errors.Is(err, ErrValidation) {
		return err.Error()
	}
	slog.ErrorContext(ctx, "ops: falha inesperada em lote do quadro", "err", err)
	return "Não foi possível concluir. Tente de novo."
}

func (s *Service) lookupVehiclePlate(ctx context.Context, scope kxdb.Scope, rawID string) string {
	vid, err := parseID(rawID)
	if err != nil {
		return ""
	}
	var plate string
	_ = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		return tx.QueryRow(ctx, `select plate from vehicles where id = $1::uuid`, vid).Scan(&plate)
	})
	return plate
}

func (s *Service) lookupCardTitle(ctx context.Context, scope kxdb.Scope, cardID string) string {
	var title string
	_ = s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		switch {
		case strings.HasPrefix(cardID, "asset:"):
			id, err := parseID(strings.TrimPrefix(cardID, "asset:"))
			if err != nil {
				return nil
			}
			_ = tx.QueryRow(ctx, `
				select coalesce(v.plate, '')
				  from board_asset_cards a
				  join vehicles v on v.id = a.vehicle_id
				 where a.id = $1::uuid`, id).Scan(&title)
		case strings.HasPrefix(cardID, "os:"):
			id, err := parseID(strings.TrimPrefix(cardID, "os:"))
			if err != nil {
				return nil
			}
			_ = tx.QueryRow(ctx, `select coalesce(title, '') from service_orders where id = $1::uuid`, id).Scan(&title)
		case strings.HasPrefix(cardID, "nc:"):
			id, err := parseID(strings.TrimPrefix(cardID, "nc:"))
			if err != nil {
				return nil
			}
			var itemCode, itemLabel string
			if err := tx.QueryRow(ctx, `
				select coalesce(n.item_code, ''),
				       coalesce(jsonb_path_query_first(tv.schema,
				         '$.sections[*].items[*] ? (@.code == $code).label', jsonb_build_object('code', n.item_code)) #>> '{}', '')
				  from nonconformities n
				  left join checklists c on c.id = n.checklist_id
				  left join checklist_template_versions tv on tv.id = c.template_version_id
				 where n.id = $1::uuid`, id).Scan(&itemCode, &itemLabel); err == nil {
				title = ncCardTitleFrom(itemLabel, itemCode)
			}
		}
		return nil
	})
	return title
}

// AddBoardAssetsBatch adiciona até 500 ativos na etapa escolhida, cada um na sua transação.
func (s *Service) AddBoardAssetsBatch(ctx context.Context, scope kxdb.Scope, vehicleIDs []string, stageID string) (BoardAssetBatchResult, error) {
	out := BoardAssetBatchResult{Skipped: []BoardAssetBatchSkipped{}}
	if len(vehicleIDs) > maxBoardBatchItems {
		return out, friendly("Selecione no máximo 500.")
	}
	stageID = strings.TrimSpace(stageID)
	if stageID == "" {
		return out, friendly("Etapa inválida.")
	}
	var boardID string
	if err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		bi, _, ok := stageInBoards(boards, stageID)
		if !ok {
			return ErrNotFound
		}
		if boards[bi].Kind == "preventive" {
			return friendly("No quadro da preventiva os cartões vêm dos planos de preventiva.")
		}
		boardID = boards[bi].ID
		return nil
	}); err != nil {
		return out, err
	}
	for _, rawVID := range vehicleIDs {
		if _, err := s.AddBoardCard(ctx, scope, rawVID, boardID, stageID); err != nil {
			out.Skipped = append(out.Skipped, BoardAssetBatchSkipped{
				VehicleID: rawVID,
				Plate:     s.lookupVehiclePlate(ctx, scope, rawVID),
				Reason:    batchReason(ctx, err, "Ativo não encontrado."),
			})
			continue
		}
		out.Added++
	}
	return out, nil
}

// MoveBoardCardsBatch move até 500 cartões para a etapa escolhida, cada um na sua transação.
func (s *Service) MoveBoardCardsBatch(ctx context.Context, scope kxdb.Scope, cardIDs []string, columnID string) (BoardCardMoveBatchResult, error) {
	out := BoardCardMoveBatchResult{Failed: []BoardCardBatchFailed{}}
	if len(cardIDs) > maxBoardBatchItems {
		return out, friendly("Selecione no máximo 500.")
	}
	columnID = strings.TrimSpace(columnID)
	if columnID == "" {
		return out, friendly("Etapa inválida.")
	}
	if err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		boards, err := ensureBoards(ctx, tx, scope)
		if err != nil {
			return err
		}
		if _, _, ok := stageInBoards(boards, columnID); !ok {
			return ErrNotFound
		}
		return nil
	}); err != nil {
		return out, err
	}
	notFoundCount := 0
	for _, cid := range cardIDs {
		if _, err := s.MoveBoardCard(ctx, scope, cid, columnID); err != nil {
			if errors.Is(err, ErrNotFound) {
				notFoundCount++
			}
			out.Failed = append(out.Failed, BoardCardBatchFailed{
				CardID: cid,
				Title:  s.lookupCardTitle(ctx, scope, cid),
				Reason: batchReason(ctx, err, "Cartão não encontrado."),
			})
			continue
		}
		out.Moved++
	}
	if len(cardIDs) > 0 && notFoundCount == len(cardIDs) {
		return BoardCardMoveBatchResult{}, ErrNotFound
	}
	return out, nil
}

// RemoveBoardCardsBatch remove do processo até 500 cartões de ativo, cada um na sua transação.
func (s *Service) RemoveBoardCardsBatch(ctx context.Context, scope kxdb.Scope, cardIDs []string) (BoardCardRemoveBatchResult, error) {
	out := BoardCardRemoveBatchResult{Failed: []BoardCardBatchFailed{}}
	if len(cardIDs) > maxBoardBatchItems {
		return out, friendly("Selecione no máximo 500.")
	}
	notFoundCount := 0
	for _, cid := range cardIDs {
		if err := s.DeleteBoardCard(ctx, scope, cid); err != nil {
			if errors.Is(err, ErrNotFound) {
				notFoundCount++
			}
			out.Failed = append(out.Failed, BoardCardBatchFailed{
				CardID: cid,
				Title:  s.lookupCardTitle(ctx, scope, cid),
				Reason: batchReason(ctx, err, "Cartão não encontrado."),
			})
			continue
		}
		out.Removed++
	}
	if len(cardIDs) > 0 && notFoundCount == len(cardIDs) {
		return BoardCardRemoveBatchResult{}, ErrNotFound
	}
	return out, nil
}
