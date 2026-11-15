package metrics

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/require"
)

type fakeBackupStore struct {
	key         string
	contentType string
	data        []byte
	size        int64
	err         error
}

func (f *fakeBackupStore) PutObject(_ context.Context, key, contentType string, body io.Reader, size int64) error {
	f.key, f.contentType, f.size = key, contentType, size
	if f.err != nil {
		return f.err
	}
	data, err := io.ReadAll(body)
	f.data = data
	return err
}

func backupTestService(store BackupObjectStore) *Service {
	return NewService(Deps{
		BackupDatabaseURL: "postgres://backup:EXAMPLE-pg-secret@db.internal:5432/kxfleet?sslmode=disable",
		BackupStore:       store,
	})
}

func TestRunPgDumpOnceUploadsCustomDumpAndAudits(t *testing.T) {
	store := &fakeBackupStore{}
	svc := backupTestService(store)
	svc.backupLookPath = func(string) (string, error) { return "pg_dump", nil }
	t.Setenv("GO_WANT_PG_DUMP_HELPER", "1")
	var commandArgs []string
	svc.backupCommand = func(ctx context.Context, _ string, args ...string) *exec.Cmd {
		commandArgs = append([]string(nil), args...)
		helperArgs := []string{"-test.run=TestPgDumpHelperProcess", "--", "pg_dump"}
		helperArgs = append(helperArgs, args...)
		return exec.CommandContext(ctx, os.Args[0], helperArgs...)
	}
	var audit backupAuditRecord
	svc.backupAudit = func(_ context.Context, record backupAuditRecord) error {
		audit = record
		return nil
	}
	now := time.Date(2026, time.November, 5, 23, 30, 0, 0, time.FixedZone("BRT", -3*60*60))

	key, err := svc.RunPgDumpOnce(context.Background(), now)
	require.NoError(t, err)
	require.Equal(t, "backups/postgres/2026-11-06/kxfleet.dump", key)
	require.Equal(t, key, store.key)
	require.Equal(t, "application/octet-stream", store.contentType)
	require.Equal(t, []byte("PGDMP-test-backup"), store.data)
	require.Equal(t, int64(len(store.data)), store.size)
	require.Equal(t, "succeeded", audit.Status)
	require.Equal(t, pgDumpCustomFormat, audit.Format)
	require.True(t, audit.Restorable)
	require.Equal(t, now.UTC().Format(time.RFC3339Nano), audit.GeneratedAt)
	for _, arg := range commandArgs {
		require.NotContains(t, arg, "EXAMPLE-pg-secret", "senha não pode aparecer nos argumentos do processo")
	}
}

func TestRunPgDumpOnceFallsBackToExplicitMetadataSnapshot(t *testing.T) {
	store := &fakeBackupStore{}
	svc := backupTestService(store)
	svc.backupLookPath = func(string) (string, error) { return "", exec.ErrNotFound }
	svc.backupMetadata = func(_ context.Context, now time.Time) ([]byte, error) {
		return []byte(fmt.Sprintf(`{"format":%q,"restorable":false,"generated_at":%q}`,
			metadataFormat, now.UTC().Format(time.RFC3339Nano))), nil
	}
	var audit backupAuditRecord
	svc.backupAudit = func(_ context.Context, record backupAuditRecord) error {
		audit = record
		return nil
	}
	now := time.Date(2026, time.November, 5, 12, 0, 0, 0, time.UTC)

	key, err := svc.RunPgDumpOnce(context.Background(), now)
	require.NoError(t, err)
	require.Equal(t, "backups/postgres/2026-11-05/kxfleet.dump", key)
	require.Equal(t, "application/json", store.contentType)
	require.Contains(t, string(store.data), `"restorable":false`)
	require.Equal(t, metadataFormat, audit.Format)
	require.False(t, audit.Restorable, "snapshot de metadados não pode ser auditado como restauração completa")
}

func TestRunPgDumpOnceDoesNotFallbackAfterDumpFailure(t *testing.T) {
	store := &fakeBackupStore{}
	svc := backupTestService(store)
	svc.backupLookPath = func(string) (string, error) { return "pg_dump", nil }
	t.Setenv("GO_WANT_PG_DUMP_HELPER", "1")
	t.Setenv("PG_DUMP_HELPER_FAIL", "1")
	svc.backupCommand = func(ctx context.Context, _ string, args ...string) *exec.Cmd {
		helperArgs := []string{"-test.run=TestPgDumpHelperProcess", "--", "pg_dump"}
		helperArgs = append(helperArgs, args...)
		return exec.CommandContext(ctx, os.Args[0], helperArgs...)
	}
	metadataCalled := false
	svc.backupMetadata = func(context.Context, time.Time) ([]byte, error) {
		metadataCalled = true
		return []byte(`{}`), nil
	}
	var audit backupAuditRecord
	svc.backupAudit = func(_ context.Context, record backupAuditRecord) error {
		audit = record
		return nil
	}

	key, err := svc.RunPgDumpOnce(context.Background(), time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC))
	require.Error(t, err)
	require.Empty(t, key)
	require.Empty(t, store.key)
	require.False(t, metadataCalled, "falha de pg_dump não pode virar metadata sucesso silencioso")
	require.Equal(t, "failed", audit.Status)
	require.Contains(t, audit.Error, "pg_dump")
}

func TestRunPgDumpOnceAuditsUploadFailure(t *testing.T) {
	store := &fakeBackupStore{err: errors.New("R2 indisponível")}
	svc := backupTestService(store)
	svc.backupLookPath = func(string) (string, error) { return "", exec.ErrNotFound }
	svc.backupMetadata = func(context.Context, time.Time) ([]byte, error) { return []byte(`{"ok":true}`), nil }
	var audit backupAuditRecord
	svc.backupAudit = func(_ context.Context, record backupAuditRecord) error {
		audit = record
		return nil
	}

	key, err := svc.RunPgDumpOnce(context.Background(), time.Date(2026, 11, 5, 12, 0, 0, 0, time.UTC))
	require.ErrorContains(t, err, "R2 indisponível")
	require.Empty(t, key)
	require.Equal(t, "failed", audit.Status)
	require.Equal(t, metadataFormat, audit.Format)
}

func TestRunPgDumpOnceRequiresConfiguration(t *testing.T) {
	svc := NewService(Deps{})
	key, err := svc.RunPgDumpOnce(context.Background(), time.Now())
	require.ErrorIs(t, err, ErrBackupNotConfigured)
	require.Empty(t, key)
}

func TestPgDumpHelperProcess(t *testing.T) {
	if os.Getenv("GO_WANT_PG_DUMP_HELPER") != "1" {
		return
	}
	if os.Getenv("PGPASSWORD") != "EXAMPLE-pg-secret" {
		_, _ = fmt.Fprint(os.Stderr, "PGPASSWORD não propagada")
		os.Exit(2)
	}
	if os.Getenv("PG_DUMP_HELPER_FAIL") == "1" {
		_, _ = fmt.Fprint(os.Stderr, "falha proposital")
		os.Exit(1)
	}
	var output string
	for _, arg := range os.Args {
		if strings.HasPrefix(arg, "--file=") {
			output = strings.TrimPrefix(arg, "--file=")
		}
	}
	if output == "" {
		os.Exit(2)
	}
	if err := os.WriteFile(output, []byte("PGDMP-test-backup"), 0o600); err != nil {
		os.Exit(2)
	}
	os.Exit(0)
}
