package metrics

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	dbgen "kxfleet/api/internal/gen/db"
)

const (
	pgDumpCustomFormat = "pg_dump_custom"
	metadataFormat     = "kxfleet_metadata_json_v1"
)

var ErrBackupNotConfigured = errors.New("metrics: PgDumpToR2 não configurado")

type BackupObjectStore interface {
	PutObject(ctx context.Context, key, contentType string, body io.Reader, size int64) error
}

type backupLookPathFunc func(file string) (string, error)
type backupCommandFunc func(ctx context.Context, name string, args ...string) *exec.Cmd
type backupMetadataFunc func(ctx context.Context, now time.Time) ([]byte, error)
type backupAuditFunc func(ctx context.Context, record backupAuditRecord) error

type backupArtifact struct {
	reader      io.Reader
	size        int64
	format      string
	contentType string
	restorable  bool
	close       func() error
}

type backupAuditRecord struct {
	Key         string `json:"key"`
	Status      string `json:"status"`
	Format      string `json:"format"`
	Bytes       int64  `json:"bytes"`
	Restorable  bool   `json:"restorable"`
	GeneratedAt string `json:"generated_at"`
	Error       string `json:"error,omitempty"`
}

func (s *Service) backupConfigured() bool {
	return s.backupStore != nil && strings.TrimSpace(s.backupDatabaseURL) != ""
}

func (s *Service) createBackupArtifact(ctx context.Context, now time.Time) (*backupArtifact, error) {
	lookPath := s.backupLookPath
	if lookPath == nil {
		lookPath = exec.LookPath
	}
	binary, err := lookPath("pg_dump")
	if err != nil {
		if !errors.Is(err, exec.ErrNotFound) {
			return nil, fmt.Errorf("pg_dump: localizar binário: %w", err)
		}
		return s.createMetadataArtifact(ctx, now)
	}
	return s.runPgDump(ctx, binary)
}

func (s *Service) runPgDump(ctx context.Context, binary string) (_ *backupArtifact, returnErr error) {
	cfg, err := pgx.ParseConfig(s.backupDatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("pg_dump: DATABASE_URL_MIGRATE inválida: %w", err)
	}
	tmp, err := os.CreateTemp("", "kxfleet-pgdump-*.dump")
	if err != nil {
		return nil, fmt.Errorf("pg_dump: arquivo temporário: %w", err)
	}
	path := tmp.Name()
	if err := tmp.Close(); err != nil {
		_ = os.Remove(path)
		return nil, fmt.Errorf("pg_dump: fechar arquivo temporário: %w", err)
	}
	defer func() {
		if returnErr != nil {
			_ = os.Remove(path)
		}
	}()

	command := exec.CommandContext
	if s.backupCommand != nil {
		command = s.backupCommand
	}
	cmd := command(ctx, binary,
		"--host="+cfg.Host,
		"--port="+strconv.FormatUint(uint64(cfg.Port), 10),
		"--username="+cfg.User,
		"--dbname="+cfg.Database,
		"--format=custom",
		"--no-owner",
		"--no-privileges",
		"--file="+path,
	)
	cmd.Env = append(os.Environ(),
		"PGPASSWORD="+cfg.Password,
		"PGCONNECT_TIMEOUT=30",
		"PGSSLMODE="+backupSSLMode(s.backupDatabaseURL, cfg.TLSConfig != nil),
	)
	var output bytes.Buffer
	cmd.Stdout = &output
	cmd.Stderr = &output
	if err := cmd.Run(); err != nil {
		message := strings.TrimSpace(output.String())
		if len(message) > 1000 {
			message = message[:1000]
		}
		if message == "" {
			return nil, fmt.Errorf("pg_dump: execução: %w", err)
		}
		return nil, fmt.Errorf("pg_dump: execução: %w: %s", err, message)
	}

	file, err := os.Open(path)
	if err != nil {
		return nil, fmt.Errorf("pg_dump: abrir dump: %w", err)
	}
	stat, err := file.Stat()
	if err != nil {
		_ = file.Close()
		return nil, fmt.Errorf("pg_dump: stat do dump: %w", err)
	}
	if stat.Size() == 0 {
		_ = file.Close()
		return nil, errors.New("pg_dump: dump vazio")
	}
	return &backupArtifact{
		reader: file, size: stat.Size(), format: pgDumpCustomFormat,
		contentType: "application/octet-stream", restorable: true,
		close: func() error {
			closeErr := file.Close()
			removeErr := os.Remove(path)
			return errors.Join(closeErr, removeErr)
		},
	}, nil
}

func backupSSLMode(databaseURL string, tls bool) string {
	if parsed, err := url.Parse(databaseURL); err == nil {
		if mode := parsed.Query().Get("sslmode"); mode != "" {
			return mode
		}
	}
	if tls {
		return "require"
	}
	return "disable"
}

func (s *Service) createMetadataArtifact(ctx context.Context, now time.Time) (*backupArtifact, error) {
	snapshot := s.backupMetadata
	if snapshot == nil {
		snapshot = s.snapshotMetadata
	}
	data, err := snapshot(ctx, now)
	if err != nil {
		return nil, fmt.Errorf("snapshot de metadados: %w", err)
	}
	if len(data) == 0 {
		return nil, errors.New("snapshot de metadados vazio")
	}
	return &backupArtifact{
		reader: bytes.NewReader(data), size: int64(len(data)), format: metadataFormat,
		contentType: "application/json", restorable: false,
		close: func() error { return nil },
	}, nil
}

type backupTableMetadata struct {
	Schema        string `json:"schema"`
	Table         string `json:"table"`
	EstimatedRows int64  `json:"estimated_rows"`
}

type backupMetadataSnapshot struct {
	Format          string                `json:"format"`
	Restorable      bool                  `json:"restorable"`
	GeneratedAt     string                `json:"generated_at"`
	Database        string                `json:"database"`
	PostgresVersion string                `json:"postgres_version"`
	Tables          []backupTableMetadata `json:"tables"`
}

func (s *Service) snapshotMetadata(ctx context.Context, now time.Time) ([]byte, error) {
	if s.pools == nil || s.pools.Worker == nil {
		return nil, errors.New("pool worker indisponível")
	}
	snapshot := backupMetadataSnapshot{
		Format: metadataFormat, Restorable: false,
		GeneratedAt: now.UTC().Format(time.RFC3339Nano), Tables: []backupTableMetadata{},
	}
	if err := s.pools.Worker.QueryRow(ctx,
		"select current_database(), current_setting('server_version')").Scan(
		&snapshot.Database, &snapshot.PostgresVersion); err != nil {
		return nil, fmt.Errorf("versão do postgres: %w", err)
	}
	rows, err := s.pools.Worker.Query(ctx, `
		select n.nspname, c.relname, greatest(c.reltuples, 0)::bigint
		from pg_class c
		join pg_namespace n on n.oid = c.relnamespace
		where c.relkind in ('r', 'p')
		  and n.nspname not in ('pg_catalog', 'information_schema')
		  and n.nspname not like 'pg_toast%'
		order by n.nspname, c.relname`)
	if err != nil {
		return nil, fmt.Errorf("listar tabelas: %w", err)
	}
	defer rows.Close()
	for rows.Next() {
		var table backupTableMetadata
		if err := rows.Scan(&table.Schema, &table.Table, &table.EstimatedRows); err != nil {
			return nil, fmt.Errorf("ler tabela: %w", err)
		}
		snapshot.Tables = append(snapshot.Tables, table)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("iterar tabelas: %w", err)
	}
	data, err := json.MarshalIndent(snapshot, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("serializar metadados: %w", err)
	}
	return data, nil
}

func (s *Service) auditPgDump(ctx context.Context, record backupAuditRecord) error {
	if s.backupAudit != nil {
		return s.backupAudit(ctx, record)
	}
	if s.pools == nil || s.pools.Worker == nil {
		return errors.New("auditoria de backup: pool worker indisponível")
	}
	diff, err := json.Marshal(record)
	if err != nil {
		return fmt.Errorf("auditoria de backup: serializar: %w", err)
	}
	if err := s.pools.WithWorkerTx(ctx, func(tx pgx.Tx) error {
		return dbgen.New(tx).InsertDemoAudit(ctx, dbgen.InsertDemoAuditParams{
			Action: "metrics.pg_dump_r2", TargetType: "postgres", Diff: diff,
		})
	}); err != nil {
		return fmt.Errorf("auditoria de backup: %w", err)
	}
	return nil
}

func joinBackupErrors(err, auditErr error) error {
	if auditErr != nil {
		auditErr = fmt.Errorf("registrar auditoria: %w", auditErr)
	}
	return errors.Join(err, auditErr)
}
