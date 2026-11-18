package ops

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	kxdb "kxfleet/api/internal/platform/db"
)

// parts_lists.go — Listas de peças reutilizáveis, por tipo de ativo (Cavalo ou Carreta).

type PartListEntry struct {
	PartID   string `json:"part_id"`
	SKU      string `json:"sku,omitempty"`
	Name     string `json:"name,omitempty"`
	Quantity int    `json:"quantity"`
}

type PartListView struct {
	ID            string          `json:"id"`
	Title         string          `json:"title"`
	Kind          string          `json:"kind"`
	ItemsCount    int             `json:"items_count"`
	CreatedByName string          `json:"created_by_name"`
	UpdatedByName string          `json:"updated_by_name"`
	CreatedAt     string          `json:"created_at"`
	UpdatedAt     string          `json:"updated_at"`
	Items         []PartListEntry `json:"items,omitempty"`
}

// PartListInput serve de corpo para criar e para editar (campos ausentes não mudam na edição).
type PartListInput struct {
	Title *string          `json:"title"`
	Kind  *string          `json:"kind"`
	Items *[]PartListEntry `json:"items"`
}

const partListSelect = `
  select l.id::text, l.title, l.kind, (select count(*) from part_list_items i where i.list_id = l.id)::int,
         coalesce(cu.name, ''), coalesce(uu.name, ''), l.created_at, l.updated_at
    from part_lists l
    left join users cu on cu.id = l.created_by
    left join users uu on uu.id = l.updated_by`

func scanPartList(row pgx.Row) (PartListView, error) {
	var (
		v        PartListView
		cAt, uAt time.Time
	)
	if err := row.Scan(&v.ID, &v.Title, &v.Kind, &v.ItemsCount, &v.CreatedByName, &v.UpdatedByName, &cAt, &uAt); err != nil {
		return v, err
	}
	v.CreatedAt, v.UpdatedAt = cAt.UTC().Format(time.RFC3339), uAt.UTC().Format(time.RFC3339)
	return v, nil
}

func (s *Service) ListPartLists(ctx context.Context, scope kxdb.Scope) ([]PartListView, error) {
	out := []PartListView{}
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		rows, err := tx.Query(ctx, partListSelect+` order by lower(l.title), l.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			v, err := scanPartList(rows)
			if err != nil {
				return err
			}
			out = append(out, v)
		}
		return rows.Err()
	})
	return out, err
}

func loadPartList(ctx context.Context, tx pgx.Tx, id string) (PartListView, error) {
	v, err := scanPartList(tx.QueryRow(ctx, partListSelect+` where l.id = $1::uuid`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return v, ErrNotFound
	}
	if err != nil {
		return v, mapWriteError(err)
	}
	rows, err := tx.Query(ctx, `select i.part_id::text, pc.sku, pc.name, i.quantity
		from part_list_items i join parts_catalog pc on pc.id = i.part_id where i.list_id = $1::uuid order by i.position, pc.name`, id)
	if err != nil {
		return v, err
	}
	defer rows.Close()
	v.Items = []PartListEntry{}
	for rows.Next() {
		var e PartListEntry
		if err := rows.Scan(&e.PartID, &e.SKU, &e.Name, &e.Quantity); err != nil {
			return v, err
		}
		v.Items = append(v.Items, e)
	}
	return v, rows.Err()
}

func (s *Service) GetPartList(ctx context.Context, scope kxdb.Scope, id string) (PartListView, error) {
	var out PartListView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) (err error) {
		out, err = loadPartList(ctx, tx, id)
		return
	})
	return out, err
}

func validateListKind(k string) error {
	if k != "cavalo" && k != "carreta" {
		return friendly("Escolha o tipo da lista: Cavalo ou Carreta.")
	}
	return nil
}

func writeListItems(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, listID string, items []PartListEntry) error {
	seen := map[string]bool{}
	for _, e := range items {
		key := strings.ToLower(e.PartID)
		if seen[key] {
			return friendly("A mesma peça aparece duas vezes na lista.")
		}
		seen[key] = true
		if e.Quantity <= 0 {
			return friendly("A quantidade de cada peça precisa ser maior que zero.")
		}
	}
	if _, err := tx.Exec(ctx, `delete from part_list_items where list_id = $1::uuid`, listID); err != nil {
		return err
	}
	for i, e := range items {
		var ok bool
		if err := tx.QueryRow(ctx, `select exists (select 1 from parts_catalog where id::text = lower($1))`, e.PartID).Scan(&ok); err != nil {
			return mapWriteError(err)
		}
		if !ok {
			return friendly("Uma das peças escolhidas não foi encontrada.")
		}
		if _, err := tx.Exec(ctx, `insert into part_list_items (tenant_id, list_id, part_id, quantity, position)
			values ($1::uuid, $2::uuid, $3::uuid, $4, $5)`, scope.TenantID.String(), listID, e.PartID, e.Quantity, i); err != nil {
			return mapWriteError(err)
		}
	}
	return nil
}

func checkListTitle(ctx context.Context, tx pgx.Tx, title, exceptID string) error {
	var exists bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from part_lists where lower(title) = lower($1) and ($2 = '' or id <> $2::uuid))`,
		title, exceptID).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return friendly("Já existe uma lista com este título.")
	}
	return nil
}

func (s *Service) CreatePartList(ctx context.Context, scope kxdb.Scope, in PartListInput) (PartListView, error) {
	if in.Title == nil || strings.TrimSpace(*in.Title) == "" {
		return PartListView{}, friendly("Dê um título à lista.")
	}
	title := strings.TrimSpace(*in.Title)
	kind := ""
	if in.Kind != nil {
		kind = *in.Kind
	}
	if err := validateListKind(kind); err != nil {
		return PartListView{}, err
	}
	var out PartListView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		if err := checkListTitle(ctx, tx, title, ""); err != nil {
			return err
		}
		var id string
		if err := tx.QueryRow(ctx, `
			insert into part_lists (tenant_id, title, kind, created_by, updated_by)
			values ($1::uuid, $2, $3, (select x.id from users x where x.id = $4::uuid), (select x.id from users x where x.id = $4::uuid))
			returning id::text`, scope.TenantID.String(), title, kind, scope.UserID.String()).Scan(&id); err != nil {
			return mapWriteError(err)
		}
		if in.Items != nil {
			if err := writeListItems(ctx, tx, scope, id, *in.Items); err != nil {
				return err
			}
		}
		var err error
		out, err = loadPartList(ctx, tx, id)
		return err
	})
	return out, err
}

func (s *Service) UpdatePartList(ctx context.Context, scope kxdb.Scope, id string, in PartListInput) (PartListView, error) {
	if in.Title != nil && strings.TrimSpace(*in.Title) == "" {
		return PartListView{}, friendly("Dê um título à lista.")
	}
	if in.Kind != nil {
		if err := validateListKind(*in.Kind); err != nil {
			return PartListView{}, err
		}
	}
	var out PartListView
	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		var locked string
		if err := tx.QueryRow(ctx, `select id::text from part_lists where id = $1::uuid for update`, id).Scan(&locked); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			return mapWriteError(err)
		}
		var title *string
		if in.Title != nil {
			t := strings.TrimSpace(*in.Title)
			title = &t
			if err := checkListTitle(ctx, tx, t, id); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `update part_lists set title = coalesce($2, title), kind = coalesce($3, kind),
			updated_by = (select x.id from users x where x.id = $4::uuid), updated_at = now() where id = $1::uuid`,
			id, title, in.Kind, scope.UserID.String()); err != nil {
			return mapWriteError(err)
		}
		if in.Items != nil {
			if err := writeListItems(ctx, tx, scope, id, *in.Items); err != nil {
				return err
			}
		}
		var err error
		out, err = loadPartList(ctx, tx, id)
		return err
	})
	return out, err
}

func (s *Service) DeletePartList(ctx context.Context, scope kxdb.Scope, id string) error {
	return s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `delete from part_lists where id = $1::uuid`, id)
		if err != nil {
			return mapWriteError(err)
		}
		if tag.RowsAffected() == 0 {
			return ErrNotFound
		}
		return nil
	})
}
