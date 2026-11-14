// cmd/bootstrap provisiona o PRIMEIRO parceiro e o primeiro usuário
// partner_admin de uma instância de produção — o caminho que antes só existia
// no seed de demo (docs/PLUG-AND-PLAY.md §8). Idempotente: reusa o parceiro se o
// slug já existir e nunca sobrescreve a senha de um usuário existente sem
// -reset-password. Conecta com DATABASE_URL_MIGRATE (role dono, fora do RLS),
// igual ao cmd/rotate-field-key.
//
// Uso:
//
//	go run ./cmd/bootstrap -partner-slug acme -partner-name "ACME Frotas" \
//	  -admin-email admin@acme.com -admin-name "Administrador"
//
// A senha pode vir em -admin-password (ou BOOTSTRAP_ADMIN_PASSWORD); se ausente,
// uma senha forte é gerada e impressa UMA vez no stdout.
package main

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"kxfleet/api/internal/platform/auth"
)

const bootstrapLock int64 = 0x6b78626f6f7473 // "kxboots"

type options struct {
	partnerSlug   string
	partnerName   string
	adminEmail    string
	adminName     string
	adminPassword string
	resetPassword bool
}

func main() {
	opts := options{}
	flag.StringVar(&opts.partnerSlug, "partner-slug", env("BOOTSTRAP_PARTNER_SLUG", ""), "slug único do parceiro (ex.: acme)")
	flag.StringVar(&opts.partnerName, "partner-name", env("BOOTSTRAP_PARTNER_NAME", ""), "nome de exibição do parceiro")
	flag.StringVar(&opts.adminEmail, "admin-email", env("BOOTSTRAP_ADMIN_EMAIL", ""), "e-mail do primeiro partner_admin")
	flag.StringVar(&opts.adminName, "admin-name", env("BOOTSTRAP_ADMIN_NAME", ""), "nome do primeiro partner_admin")
	flag.StringVar(&opts.adminPassword, "admin-password", env("BOOTSTRAP_ADMIN_PASSWORD", ""), "senha do admin; vazio gera uma forte e imprime")
	flag.BoolVar(&opts.resetPassword, "reset-password", false, "se o usuário já existir, redefine a senha (senão falha)")
	flag.Parse()

	if err := run(opts); err != nil {
		log.Fatal("bootstrap: ", err)
	}
}

func run(opts options) error {
	opts.partnerSlug = strings.TrimSpace(opts.partnerSlug)
	opts.partnerName = strings.TrimSpace(opts.partnerName)
	opts.adminEmail = strings.ToLower(strings.TrimSpace(opts.adminEmail))
	opts.adminName = strings.TrimSpace(opts.adminName)
	if opts.partnerSlug == "" || opts.partnerName == "" || opts.adminEmail == "" || opts.adminName == "" {
		return errors.New("obrigatórios: -partner-slug, -partner-name, -admin-email, -admin-name")
	}
	if !strings.Contains(opts.adminEmail, "@") {
		return fmt.Errorf("e-mail inválido: %s", opts.adminEmail)
	}

	generated := false
	if opts.adminPassword == "" {
		pwd, err := generatePassword()
		if err != nil {
			return err
		}
		opts.adminPassword = pwd
		generated = true
	} else if len(opts.adminPassword) < 12 {
		return errors.New("a senha informada deve ter ao menos 12 caracteres")
	}

	databaseURL := os.Getenv("DATABASE_URL_MIGRATE")
	if databaseURL == "" {
		return errors.New("variável de ambiente ausente: DATABASE_URL_MIGRATE")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, databaseURL)
	if err != nil {
		return fmt.Errorf("conectar: %w", err)
	}
	defer func() { _ = conn.Close(context.Background()) }()

	tx, err := conn.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return fmt.Errorf("iniciar transação: %w", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, "select pg_advisory_xact_lock($1)", bootstrapLock); err != nil {
		return fmt.Errorf("lock de bootstrap: %w", err)
	}

	partnerID, partnerReused, err := upsertPartner(ctx, tx, opts)
	if err != nil {
		return err
	}
	userID, userExisted, err := upsertAdminUser(ctx, tx, opts)
	if err != nil {
		return err
	}
	if err := ensureMembership(ctx, tx, userID, partnerID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit: %w", err)
	}

	printSummary(opts, partnerID, userID, partnerReused, userExisted, generated)
	return nil
}

// upsertPartner cria o parceiro ou reusa o existente de mesmo slug.
func upsertPartner(ctx context.Context, tx pgx.Tx, opts options) (uuid.UUID, bool, error) {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `select id from partners where slug = $1`, opts.partnerSlug).Scan(&id)
	if err == nil {
		return id, true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, false, fmt.Errorf("consultar parceiro: %w", err)
	}
	branding, _ := json.Marshal(map[string]any{"name": opts.partnerName})
	if err := tx.QueryRow(ctx,
		`insert into partners (slug, name, branding) values ($1, $2, $3) returning id`,
		opts.partnerSlug, opts.partnerName, branding).Scan(&id); err != nil {
		return uuid.Nil, false, fmt.Errorf("criar parceiro: %w", err)
	}
	return id, false, nil
}

// upsertAdminUser cria o usuário admin ou, com -reset-password, redefine a senha
// de um existente. Sem a flag, falha para não sobrescrever credenciais por engano.
func upsertAdminUser(ctx context.Context, tx pgx.Tx, opts options) (uuid.UUID, bool, error) {
	hash, err := auth.HashPassword(opts.adminPassword)
	if err != nil {
		return uuid.Nil, false, fmt.Errorf("hash da senha: %w", err)
	}
	authJSON := json.RawMessage(fmt.Sprintf(`{"password_hash": %q}`, hash))

	var id uuid.UUID
	err = tx.QueryRow(ctx, `select id from users where email = $1`, opts.adminEmail).Scan(&id)
	switch {
	case err == nil:
		if !opts.resetPassword {
			return uuid.Nil, false, fmt.Errorf("usuário %s já existe; use -reset-password para redefinir a senha", opts.adminEmail)
		}
		if _, err := tx.Exec(ctx,
			`update users set auth = jsonb_set(coalesce(auth, '{}'::jsonb), '{password_hash}', to_jsonb($2::text)), name = $3, status = 'active', updated_at = now() where id = $1`,
			id, hash, opts.adminName); err != nil {
			return uuid.Nil, false, fmt.Errorf("redefinir senha: %w", err)
		}
		return id, true, nil
	case errors.Is(err, pgx.ErrNoRows):
		newID, err := uuid.NewV7()
		if err != nil {
			return uuid.Nil, false, fmt.Errorf("uuid: %w", err)
		}
		if _, err := tx.Exec(ctx,
			`insert into users (id, email, name, auth, status) values ($1, $2, $3, $4, 'active')`,
			newID, opts.adminEmail, opts.adminName, authJSON); err != nil {
			return uuid.Nil, false, fmt.Errorf("criar usuário: %w", err)
		}
		return newID, false, nil
	default:
		return uuid.Nil, false, fmt.Errorf("consultar usuário: %w", err)
	}
}

// ensureMembership garante a membership partner_admin (idempotente).
func ensureMembership(ctx context.Context, tx pgx.Tx, userID, partnerID uuid.UUID) error {
	if _, err := tx.Exec(ctx,
		`insert into memberships (user_id, scope_type, scope_id, tenant_id, role)
		 values ($1, 'partner', $2, null, 'partner_admin')
		 on conflict (user_id, scope_type, scope_id, role) do nothing`,
		userID, partnerID); err != nil {
		return fmt.Errorf("criar membership: %w", err)
	}
	return nil
}

func printSummary(opts options, partnerID, userID uuid.UUID, partnerReused, userExisted, generated bool) {
	var b strings.Builder
	fmt.Fprintln(&b, "bootstrap concluído")
	fmt.Fprintf(&b, "  parceiro:  %s (%s)%s\n", opts.partnerName, partnerID, cond(partnerReused, " [reusado]", " [criado]"))
	fmt.Fprintf(&b, "  admin:     %s <%s> (%s)%s\n", opts.adminName, opts.adminEmail, userID, cond(userExisted, " [senha redefinida]", " [criado]"))
	fmt.Fprintf(&b, "  papel:     partner_admin (scope partner)\n")
	if generated {
		fmt.Fprintf(&b, "\n  SENHA GERADA (guarde agora, não será exibida de novo):\n    %s\n", opts.adminPassword)
	}
	_, _ = os.Stdout.WriteString(b.String())
}

func cond(v bool, yes, no string) string {
	if v {
		return yes
	}
	return no
}

// generatePassword devolve uma senha forte url-safe (~32 chars) de 24 bytes aleatórios.
func generatePassword() (string, error) {
	buf := make([]byte, 24)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("gerar senha: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}
