package ops

import (
	"bytes"
	"context"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"
	"github.com/xuri/excelize/v2"

	kxdb "kxfleet/api/internal/platform/db"
)

const (
	maxImportBodyBytes = 5 << 20
	maxImportRows      = 5000
)

type RowError struct {
	Line    int    `json:"line"`
	Message string `json:"message"`
}

var headerAccentReplacer = strings.NewReplacer(
	"á", "a", "à", "a", "â", "a", "ã", "a", "ä", "a",
	"Á", "a", "À", "a", "Â", "a", "Ã", "a", "Ä", "a",
	"é", "e", "ê", "e", "ë", "e",
	"É", "e", "Ê", "e", "Ë", "e",
	"í", "i", "ï", "i",
	"Í", "i", "Ï", "i",
	"ó", "o", "ô", "o", "õ", "o", "ö", "o",
	"Ó", "o", "Ô", "o", "Õ", "o", "Ö", "o",
	"ú", "u", "ü", "u",
	"Ú", "u", "Ü", "u",
	"ç", "c", "Ç", "c",
)

func (a *API) importUpload(w http.ResponseWriter, r *http.Request) {
	p, ok := opsPrincipal(w, r)
	if !ok {
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxImportBodyBytes)
	if err := r.ParseMultipartForm(maxImportBodyBytes); err != nil {
		writeServiceError(w, validationError("arquivo inválido ou maior que 5 MiB"))
		return
	}

	entity := strings.TrimSpace(r.FormValue("entity"))
	if entity != "drivers" && entity != "vehicles" {
		writeServiceError(w, validationError("entidade deve ser 'drivers' ou 'vehicles'"))
		return
	}

	file, header, err := r.FormFile("file")
	if err != nil {
		writeServiceError(w, validationError("arquivo é obrigatório"))
		return
	}
	defer file.Close()

	rows, err := parseSpreadsheetRows(header.Filename, file)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	if len(rows) < 2 {
		writeServiceError(w, validationError("planilha vazia ou sem linhas de dados"))
		return
	}
	if len(rows)-1 > maxImportRows {
		writeServiceError(w, validationError("máximo de 5000 linhas por carga"))
		return
	}

	job, rowErrors, err := a.svc.ImportRegistry(r.Context(), p.Scope, entity, header.Filename, rows)
	if err != nil {
		writeServiceError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{
		"job":    job,
		"errors": rowErrors,
	})
}

func (a *API) importTemplate(w http.ResponseWriter, r *http.Request) {
	if _, ok := opsPrincipal(w, r); !ok {
		return
	}

	entity := strings.TrimSpace(r.URL.Query().Get("entity"))
	var headers, example []string
	switch entity {
	case "drivers":
		headers = []string{"nome", "email", "celular", "whatsapp", "cpf", "rg", "endereco", "complemento", "cnh_numero", "cnh_categoria", "cnh_validade", "unidade", "status"}
		example = []string{"João da Silva", "joao@empresa.com.br", "(11) 99999-9999", "(11) 99999-9999", "000.000.000-00", "00.000.000-0", "Rua das Flores, 100, Centro, São Paulo, SP", "Bloco 1, Apto. 1", "01234567890", "E", "2027-05-20", "MATRIZ", "ativo"}
	case "vehicles":
		headers = []string{"placa", "tipo", "marca", "modelo", "ano", "frota", "unidade", "odometro_km", "status"}
		example = []string{"ABC1D23", "caminhão", "Volvo", "FH 460", "2021", "FROTA-001", "MATRIZ", "150000", "ativo"}
	default:
		writeServiceError(w, validationError("entidade deve ser 'drivers' ou 'vehicles'"))
		return
	}

	f := excelize.NewFile()
	defer func() { _ = f.Close() }()

	sheet := f.GetSheetName(0)
	for rowNum, vals := range [][]string{headers, example} {
		for colIdx, val := range vals {
			ref, err := excelize.CoordinatesToCellName(colIdx+1, rowNum+1)
			if err != nil {
				writeServiceError(w, err)
				return
			}
			if err := f.SetCellValue(sheet, ref, val); err != nil {
				writeServiceError(w, err)
				return
			}
		}
	}

	buf, err := f.WriteToBuffer()
	if err != nil {
		writeServiceError(w, err)
		return
	}

	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="modelo_%s.xlsx"`, entity))
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(buf.Bytes())
}

func parseSpreadsheetRows(filename string, r io.Reader) ([][]string, error) {
	switch strings.ToLower(filepath.Ext(filename)) {
	case ".xlsx":
		f, err := excelize.OpenReader(r)
		if err != nil {
			return nil, validationError("não foi possível ler a planilha XLSX")
		}
		defer func() { _ = f.Close() }()

		sheet := f.GetSheetName(0)
		if sheet == "" {
			return nil, validationError("planilha XLSX sem abas")
		}
		rows, err := f.GetRows(sheet)
		if err != nil {
			return nil, validationError("não foi possível ler as linhas da planilha XLSX")
		}
		return rows, nil

	case ".csv":
		raw, err := io.ReadAll(r)
		if err != nil {
			return nil, validationError("não foi possível ler o arquivo CSV")
		}
		raw = bytes.TrimPrefix(raw, []byte{0xEF, 0xBB, 0xBF})

		firstLine := string(raw)
		if nl := strings.IndexByte(firstLine, '\n'); nl >= 0 {
			firstLine = firstLine[:nl]
		}
		comma := ','
		if strings.Count(firstLine, ";") > strings.Count(firstLine, ",") {
			comma = ';'
		}

		cr := csv.NewReader(bytes.NewReader(raw))
		cr.Comma = comma
		cr.FieldsPerRecord = -1
		rows, err := cr.ReadAll()
		if err != nil {
			return nil, validationError("arquivo CSV inválido")
		}
		return rows, nil

	default:
		return nil, validationError("formato de arquivo inválido; use .csv ou .xlsx")
	}
}

func (s *Service) ImportRegistry(ctx context.Context, scope kxdb.Scope, entity, filename string, rows [][]string) (BulkUploadJob, []RowError, error) {
	if entity != "drivers" && entity != "vehicles" {
		return BulkUploadJob{}, nil, validationError("entidade deve ser 'drivers' ou 'vehicles'")
	}
	if len(rows) < 2 {
		return BulkUploadJob{}, nil, validationError("planilha vazia ou sem linhas de dados")
	}
	if len(rows)-1 > maxImportRows {
		return BulkUploadJob{}, nil, validationError("máximo de 5000 linhas por carga")
	}

	idx := headerIndex(rows[0])
	rowErrors := []RowError{}
	processed := 0
	var job BulkUploadJob

	err := s.pools.WithRequestTx(ctx, scope, func(tx pgx.Tx) error {
		for i := 1; i < len(rows); i++ {
			row := rows[i]
			if isEmptyRow(row) {
				continue
			}
			lineNo := i + 1

			var (
				insertSQL string
				args      []any
				valErr    string
				prepErr   error
			)
			switch entity {
			case "drivers":
				insertSQL, args, valErr, prepErr = s.prepareDriverImportRow(ctx, tx, scope, idx, row)
			case "vehicles":
				insertSQL, args, valErr, prepErr = s.prepareVehicleImportRow(ctx, tx, scope, idx, row)
			}
			if prepErr != nil {
				return prepErr
			}
			if valErr != "" {
				rowErrors = append(rowErrors, RowError{Line: lineNo, Message: valErr})
				continue
			}

			// Savepoint isola falhas de constraint por linha sem abortar a transação do lote.
			sp, err := tx.Begin(ctx)
			if err != nil {
				return err
			}
			if _, err := sp.Exec(ctx, insertSQL, args...); err != nil {
				_ = sp.Rollback(ctx)
				mappedErr := mapWriteError(err)
				if entity == "drivers" {
					mappedErr = mapDriverWriteError(err)
				}
				rowErrors = append(rowErrors, RowError{Line: lineNo, Message: mappedErr.Error()})
				continue
			}
			if err := sp.Commit(ctx); err != nil {
				return err
			}
			processed++
		}

		total := processed + len(rowErrors)
		status := "completed"
		if processed == 0 {
			status = "failed"
		}

		var jobID string
		err := tx.QueryRow(ctx, `
		  insert into upload_jobs
		    (tenant_id, entity, filename, total_rows, processed_rows, error_rows, status)
		  values ($1::uuid, $2, $3, $4, $5, $6, $7)
		  returning id::text`,
			scope.TenantID.String(), entity, filename, total, processed, len(rowErrors), status,
		).Scan(&jobID)
		if err != nil {
			return mapWriteError(err)
		}

		job, err = scanUploadJob(tx.QueryRow(ctx, uploadJobSelect+` where id = $1::uuid`, jobID))
		return err
	})
	if err != nil {
		return BulkUploadJob{}, nil, err
	}
	return job, rowErrors, nil
}

func (s *Service) prepareDriverImportRow(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, idx map[string]int, row []string) (string, []any, string, error) {
	name := cell(idx, row, "nome", "name")
	if name == "" {
		return "", nil, "nome é obrigatório", nil
	}

	email, emailErr := ValidateDriverEmail(cell(idx, row, "email", "e_mail"))
	if emailErr != nil {
		return "", nil, emailErr.Error(), nil
	}
	rgMasked, rgErr := NormalizeDriverRG(cell(idx, row, "rg"))
	if rgErr != nil {
		return "", nil, rgErr.Error(), nil
	}

	cpfDigits, cpfMasked, cpfErr := NormalizeDriverCPF(cell(idx, row, "cpf", "cpf_masked"))
	if cpfErr != nil {
		return "", nil, cpfErr.Error(), nil
	}
	cpfHash := HashDriverCPF(s.fieldKey, scope.TenantID, cpfDigits)

	var dupCPF bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from drivers where tenant_id = $1::uuid and cpf_hash = $2)`,
		scope.TenantID.String(), cpfHash,
	).Scan(&dupCPF); err != nil {
		return "", nil, "", err
	}
	if dupCPF {
		return "", nil, msgDuplicateDriverCPF, nil
	}

	cnhNumber := cell(idx, row, "cnh_numero", "cnh", "cnh_number")
	cnhCategory := strings.ToUpper(cell(idx, row, "cnh_categoria", "categoria", "cnh_category"))

	cnhExpiresAt, ok := parseDate(cell(idx, row, "cnh_validade", "validade", "cnh_expires_at"))
	if !ok {
		return "", nil, "validade da CNH inválida", nil
	}

	status, ok := normalizeDriverStatus(cell(idx, row, "status", "situacao"))
	if !ok {
		return "", nil, "status inválido", nil
	}

	unitRaw := cell(idx, row, "unidade", "unit", "unidade_nome")
	unitID, errMsg, err := resolveUnitID(ctx, tx, scope, unitRaw)
	if err != nil {
		return "", nil, "", err
	}
	if errMsg != "" {
		return "", nil, errMsg, nil
	}

	phone := cell(idx, row, "celular", "telefone", "phone")
	whatsapp := cell(idx, row, "whatsapp")
	address := cell(idx, row, "endereco", "address")
	complement := cell(idx, row, "complemento", "address_complement")
	query := `insert into drivers (tenant_id, name, cpf_masked, cpf_hash, cnh_number, cnh_category, cnh_expires_at, unit_id, phone, status, score,
	  email, whatsapp, rg_masked, address, address_complement)
	  values ($1::uuid,$2,$3,$4,$5,$6,nullif($7,'')::date,$8,$9,$10,100,$11,$12,$13,$14,$15)`
	args := []any{
		scope.TenantID.String(),
		name,
		cpfMasked,
		cpfHash,
		cnhNumber,
		cnhCategory,
		cnhExpiresAt,
		unitID,
		phone,
		status,
		email,
		whatsapp,
		rgMasked,
		address,
		complement,
	}
	return query, args, "", nil
}

func (s *Service) prepareVehicleImportRow(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, idx map[string]int, row []string) (string, []any, string, error) {
	plate := strings.ToUpper(strings.ReplaceAll(cell(idx, row, "placa", "plate"), " ", ""))
	if plate == "" {
		return "", nil, "placa é obrigatória", nil
	}

	kind, ok := importVehicleKind(cell(idx, row, "tipo", "kind", "categoria"))
	if !ok {
		return "", nil, "tipo de veículo inválido", nil
	}

	brand := cell(idx, row, "marca", "brand")
	model := cell(idx, row, "modelo", "model")
	fleetNumber := cell(idx, row, "frota", "fleet_number", "numero_frota")

	yearRaw := cell(idx, row, "ano", "year")
	if yearRaw != "" {
		if _, err := strconv.Atoi(yearRaw); err != nil {
			return "", nil, "ano inválido", nil
		}
	}

	odometerRaw := cell(idx, row, "odometro_km", "odometro", "odometer_km", "km")
	if odometerRaw != "" {
		if _, err := strconv.Atoi(odometerRaw); err != nil {
			return "", nil, "odômetro inválido", nil
		}
	}

	status, ok := normalizeVehicleStatus(cell(idx, row, "status", "situacao"))
	if !ok {
		return "", nil, "status inválido", nil
	}

	unitRaw := cell(idx, row, "unidade", "unit", "unidade_nome")
	unitID, errMsg, err := resolveUnitID(ctx, tx, scope, unitRaw)
	if err != nil {
		return "", nil, "", err
	}
	if errMsg != "" {
		return "", nil, errMsg, nil
	}

	query := `insert into vehicles (tenant_id, unit_id, plate, kind, brand, model, year, fleet_number, status, odometer_km) values ($1::uuid,$2,$3,$4,$5,$6,nullif($7,'')::int,$8,$9,nullif($10,'')::int)`
	args := []any{
		scope.TenantID.String(),
		unitID,
		plate,
		kind,
		brand,
		model,
		yearRaw,
		fleetNumber,
		status,
		odometerRaw,
	}
	return query, args, "", nil
}

func resolveUnitID(ctx context.Context, tx pgx.Tx, scope kxdb.Scope, unitRaw string) (any, string, error) {
	if unitRaw == "" {
		return nil, "", nil
	}
	var id string
	err := tx.QueryRow(ctx, `
	  select id::text from units
	  where tenant_id = $1::uuid and (lower(code) = lower($2) or lower(name) = lower($2))
	  limit 1`,
		scope.TenantID.String(), unitRaw,
	).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, fmt.Sprintf("unidade '%s' não encontrada", unitRaw), nil
	}
	if err != nil {
		return nil, "", err
	}
	return id, "", nil
}

func isEmptyRow(row []string) bool {
	for _, c := range row {
		if strings.TrimSpace(c) != "" {
			return false
		}
	}
	return true
}

func normalizeHeader(s string) string {
	s = strings.TrimPrefix(s, "\ufeff")
	s = strings.TrimSpace(s)
	s = headerAccentReplacer.Replace(s)
	s = strings.ToLower(s)
	s = strings.ReplaceAll(s, " ", "_")
	s = strings.ReplaceAll(s, "-", "_")
	return s
}

func headerIndex(header []string) map[string]int {
	idx := make(map[string]int, len(header))
	for i, h := range header {
		key := normalizeHeader(h)
		if key != "" {
			if _, exists := idx[key]; !exists {
				idx[key] = i
			}
		}
	}
	return idx
}

func cell(idx map[string]int, row []string, aliases ...string) string {
	for _, alias := range aliases {
		col, ok := idx[alias]
		if !ok {
			continue
		}
		if col < 0 || col >= len(row) {
			return ""
		}
		return strings.TrimSpace(row[col])
	}
	return ""
}

func maskCPF(raw string) string {
	trimmed := strings.TrimSpace(raw)
	var b strings.Builder
	b.Grow(11)
	for _, r := range trimmed {
		if unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	digits := b.String()
	if len(digits) != 11 {
		return trimmed
	}
	return "***." + digits[3:6] + "." + digits[6:9] + "-**"
}

func parseDate(raw string) (string, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", true
	}
	for _, layout := range []string{"2006-01-02", "02/01/2006"} {
		if t, err := time.Parse(layout, s); err == nil {
			return t.Format("2006-01-02"), true
		}
	}
	return "", false
}

func normalizeDriverStatus(raw string) (string, bool) {
	switch normalizeHeader(raw) {
	case "", "ativo", "active":
		return "active", true
	case "bloqueado", "blocked":
		return "blocked", true
	case "inativo", "inactive":
		return "inactive", true
	default:
		return "", false
	}
}

func normalizeVehicleStatus(raw string) (string, bool) {
	switch normalizeHeader(raw) {
	case "", "ativo", "active":
		return "active", true
	case "bloqueado", "blocked":
		return "blocked", true
	case "manutencao", "maintenance":
		return "maintenance", true
	case "inativo", "inactive":
		return "inactive", true
	default:
		return "", false
	}
}

func importVehicleKind(raw string) (string, bool) {
	switch normalizeHeader(raw) {
	case "cavalo", "cavalo_mecanico", "tractor":
		return "tractor", true
	case "carreta", "reboque", "trailer":
		return "trailer", true
	case "caminhao", "truck":
		return "truck", true
	case "van":
		return "van", true
	case "utilitario", "utility":
		return "utility", true
	case "", "outro", "other":
		return "other", true
	default:
		return "", false
	}
}
