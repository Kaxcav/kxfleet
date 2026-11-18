// cmd/import-rabbot converte formulários da plataforma anterior (JSON) em
// templates do kxfleet, gravando <slug>.template.json e <slug>.report.md.
// Sem -apply não grava em banco nem chama a API.
//
// Uso: import-rabbot -in <arquivo.json|diretório> -out <diretório>
//
// Com -apply, carrega os formulários no tenant (-tenant slug ou uuid) usando
// DATABASE_URL_MIGRATE (como cmd/bootstrap): cria categorias de NC e campos
// customizados que faltarem, o template e a versão em rascunho; -publish
// publica; -dry-run mostra o que faria sem gravar. Código de saída 1 se algum
// formulário falhar (os demais continuam).
//
//	import-rabbot -in forms/ -apply -tenant acme [-publish] [-dry-run] [-out dir]
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	genapi "kxfleet/api/internal/gen/api"
	"kxfleet/api/internal/rabbotimport"
)

func main() {
	os.Exit(run(os.Args[1:], os.Stdout, os.Stderr))
}

type templateFile struct {
	Name   string                `json:"name"`
	Kind   string                `json:"kind"`
	Schema genapi.TemplateSchema `json:"schema"`
}

func run(args []string, stdout, stderr io.Writer) int {
	fs := flag.NewFlagSet("import-rabbot", flag.ContinueOnError)
	fs.SetOutput(stderr)
	in := fs.String("in", "", "arquivo .json ou diretório com formulários de origem")
	out := fs.String("out", "", "diretório de saída (criado se não existir); opcional com -apply")
	apply := fs.Bool("apply", false, "carrega os formulários no banco do tenant (DATABASE_URL_MIGRATE)")
	tenant := fs.String("tenant", "", "slug ou uuid do tenant (obrigatório com -apply)")
	publish := fs.Bool("publish", false, "com -apply: publica a versão carregada")
	dryRun := fs.Bool("dry-run", false, "com -apply: mostra o que faria, sem gravar")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *in == "" {
		fmt.Fprintln(stderr, "uso: import-rabbot -in <arquivo|diretório> -out <diretório> [-apply -tenant <slug|uuid> [-publish] [-dry-run]]")
		return 2
	}
	if *apply {
		if strings.TrimSpace(*tenant) == "" {
			fmt.Fprintln(stderr, "erro: -apply exige -tenant <slug ou uuid>")
			return 2
		}
	} else {
		if *out == "" {
			fmt.Fprintln(stderr, "uso: import-rabbot -in <arquivo|diretório> -out <diretório>")
			return 2
		}
		if *tenant != "" || *publish || *dryRun {
			fmt.Fprintln(stderr, "erro: -tenant, -publish e -dry-run só valem com -apply")
			return 2
		}
	}

	files, err := listInputs(*in)
	if err != nil {
		fmt.Fprintln(stderr, "erro:", err)
		return 1
	}
	if *out != "" {
		if err := os.MkdirAll(*out, 0o755); err != nil {
			fmt.Fprintln(stderr, "erro:", err)
			return 1
		}
	}

	failed := false
	converted := 0
	byCode := map[string]int{}
	usedSlugs := map[string]bool{}
	var all []rabbotimport.Result
	for _, f := range files {
		raw, err := os.ReadFile(f)
		if err != nil {
			fmt.Fprintf(stderr, "erro: %s: %v\n", f, err)
			failed = true
			continue
		}
		results, err := rabbotimport.Convert(raw)
		if err != nil {
			fmt.Fprintf(stderr, "erro: %s: %v\n", f, err)
			failed = true
			continue
		}
		for _, r := range results {
			all = append(all, r)
			if *out == "" {
				converted++
				for _, w := range r.Warnings {
					byCode[w.Code]++
				}
				continue
			}
			slug := uniqueSlug(rabbotimport.Slug(r.TemplateName), usedSlugs)
			tf := templateFile{Name: r.TemplateName, Kind: r.Kind, Schema: r.Schema}
			data, err := json.MarshalIndent(tf, "", "  ")
			if err != nil {
				fmt.Fprintf(stderr, "erro: %s: %v\n", f, err)
				failed = true
				continue
			}
			if err := os.WriteFile(filepath.Join(*out, slug+".template.json"), append(data, '\n'), 0o644); err != nil {
				fmt.Fprintf(stderr, "erro: %v\n", err)
				failed = true
				continue
			}
			if err := os.WriteFile(filepath.Join(*out, slug+".report.md"), []byte(report(r)), 0o644); err != nil {
				fmt.Fprintf(stderr, "erro: %v\n", err)
				failed = true
				continue
			}
			converted++
			for _, w := range r.Warnings {
				byCode[w.Code]++
			}
		}
	}

	fmt.Fprintf(stdout, "formulários convertidos: %d\n", converted)
	total := 0
	codes := make([]string, 0, len(byCode))
	for c, n := range byCode {
		codes = append(codes, c)
		total += n
	}
	sort.Strings(codes)
	fmt.Fprintf(stdout, "avisos: %d\n", total)
	for _, c := range codes {
		fmt.Fprintf(stdout, "  %s: %d\n", c, byCode[c])
	}
	if *apply {
		if len(all) == 0 {
			fmt.Fprintln(stderr, "erro: nenhum formulário para carregar")
			return 1
		}
		if !applyAll(*tenant, all, rabbotimport.ApplyOptions{Publish: *publish, DryRun: *dryRun}, stdout, stderr) {
			failed = true
		}
	}
	if failed {
		return 1
	}
	return 0
}

// applyAll conecta com DATABASE_URL_MIGRATE (igual ao cmd/bootstrap), carrega
// os resultados e imprime o resumo. Devolve false se algo falhou.
func applyAll(tenant string, all []rabbotimport.Result, opts rabbotimport.ApplyOptions, stdout, stderr io.Writer) bool {
	url := os.Getenv("DATABASE_URL_MIGRATE")
	if url == "" {
		fmt.Fprintln(stderr, "erro: variável de ambiente ausente: DATABASE_URL_MIGRATE")
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, url)
	if err != nil {
		fmt.Fprintf(stderr, "erro: conectar: %v\n", err)
		return false
	}
	defer func() { _ = conn.Close(context.Background()) }()

	sums, err := rabbotimport.Apply(ctx, conn, tenant, all, opts)
	if err != nil {
		fmt.Fprintf(stderr, "erro: %v\n", err)
		return false
	}
	return printApply(stdout, stderr, sums, opts)
}

func printApply(stdout, stderr io.Writer, sums []rabbotimport.FormSummary, opts rabbotimport.ApplyOptions) bool {
	mode := "carga"
	if opts.DryRun {
		mode = "carga (DRY-RUN: nada foi gravado)"
	}
	fmt.Fprintf(stdout, "\n%s:\n", mode)
	counts := map[rabbotimport.Outcome]int{}
	cats, fields := 0, 0
	for _, s := range sums {
		counts[s.Outcome]++
		cats += len(s.CategoriesCreated)
		fields += len(s.FieldsCreated)
		switch s.Outcome {
		case rabbotimport.OutcomeFailed:
			fmt.Fprintf(stdout, "  [falhou]     %s (%s): %v\n", s.TemplateName, orDash(s.SourceID), s.Err)
			fmt.Fprintf(stderr, "erro: formulário %q: %v\n", s.TemplateName, s.Err)
			continue
		}
		pub := ""
		if s.Published {
			pub = ", publicada"
		}
		fmt.Fprintf(stdout, "  [%-9s]  %s (%s): versão %d%s; %s\n", s.Outcome, s.TemplateName, orDash(s.SourceID), s.Version, pub, s.Detail)
		if len(s.CategoriesCreated) > 0 {
			fmt.Fprintf(stdout, "      categorias de NC criadas: %s\n", strings.Join(s.CategoriesCreated, ", "))
		}
		if len(s.FieldsCreated) > 0 {
			fmt.Fprintf(stdout, "      campos customizados criados: %s\n", strings.Join(s.FieldsCreated, ", "))
		}
	}
	fmt.Fprintf(stdout, "criados: %d, atualizados: %d, pulados: %d, falhas: %d; categorias criadas: %d, campos criados: %d\n",
		counts[rabbotimport.OutcomeCreated], counts[rabbotimport.OutcomeUpdated], counts[rabbotimport.OutcomeSkipped],
		counts[rabbotimport.OutcomeFailed], cats, fields)
	return counts[rabbotimport.OutcomeFailed] == 0
}

func uniqueSlug(base string, used map[string]bool) string {
	if base == "" {
		base = "formulario"
	}
	cand := base
	for i := 2; used[cand]; i++ {
		cand = fmt.Sprintf("%s_%d", base, i)
	}
	used[cand] = true
	return cand
}

func listInputs(in string) ([]string, error) {
	st, err := os.Stat(in)
	if err != nil {
		return nil, err
	}
	if !st.IsDir() {
		return []string{in}, nil
	}
	ents, err := os.ReadDir(in)
	if err != nil {
		return nil, err
	}
	var files []string
	for _, e := range ents {
		n := e.Name()
		if e.IsDir() || strings.HasPrefix(n, "_") || !strings.EqualFold(filepath.Ext(n), ".json") {
			continue
		}
		files = append(files, filepath.Join(in, n))
	}
	sort.Strings(files)
	return files, nil
}

func report(r rabbotimport.Result) string {
	var b strings.Builder
	fmt.Fprintf(&b, "# %s\n\n", r.TemplateName)
	fmt.Fprintf(&b, "- Id de origem: %s\n", orDash(r.SourceID))

	byType := map[string]int{}
	jumps := 0
	var fields, fixedCats []string
	for _, s := range r.Schema.Sections {
		for _, it := range s.Items {
			byType[string(it.Type)]++
			if it.NextItemCode != nil && *it.NextItemCode != "" {
				jumps++
			}
			if it.Options != nil {
				for _, o := range *it.Options {
					if o.NextItemCode != nil && *o.NextItemCode != "" {
						jumps++
					}
				}
			}
			if it.UpdateCustomFieldCode != nil {
				fields = append(fields, *it.UpdateCustomFieldCode)
			}
			if it.Config != nil && it.Config.FixedCategoryCode != nil {
				fixedCats = append(fixedCats, *it.Config.FixedCategoryCode)
			}
			if it.NcCategoryCode != nil && *it.NcCategoryCode != "" {
				fixedCats = append(fixedCats, *it.NcCategoryCode)
			}
		}
	}
	dropped := 0
	byCode := map[string][]rabbotimport.Warning{}
	for _, w := range r.Warnings {
		byCode[w.Code] = append(byCode[w.Code], w)
		if w.Code == "jump_dropped" {
			dropped++
		}
	}
	fmt.Fprintf(&b, "- Saltos convertidos: %d\n- Saltos descartados: %d\n\n", jumps, dropped)

	b.WriteString("## Itens por tipo\n\n")
	types := make([]string, 0, len(byType))
	for t := range byType {
		types = append(types, t)
	}
	sort.Strings(types)
	for _, t := range types {
		fmt.Fprintf(&b, "- %s: %d\n", t, byType[t])
	}

	b.WriteString("\n## Campos customizados exigidos (criar no tenant antes de publicar)\n\n")
	if len(r.VehicleFields) == 0 && len(fields) > 0 {
		writeSet(&b, fields) // código especial (odometer_km) ou resultado sem metadados
	} else if len(r.VehicleFields) == 0 {
		b.WriteString("Nenhum.\n")
	}
	for _, f := range r.VehicleFields {
		line := fmt.Sprintf("- %s (%s) — rótulo %q", f.Code, f.FieldType, f.Label)
		if len(f.Options) > 0 {
			line += " — opções: " + strings.Join(f.Options, ", ")
		}
		b.WriteString(line + "\n")
	}
	if len(r.VehicleFields) > 0 && hasOdometer(fields) {
		b.WriteString("- odometer_km — campo nativo do veículo (não é campo customizado)\n")
	}
	b.WriteString("\n## Categorias de NC exigidas (criadas em nc_categories pelo -apply se faltarem)\n\n")
	if len(r.NCCategories) == 0 && len(fixedCats) > 0 {
		writeSet(&b, fixedCats)
	} else if len(r.NCCategories) == 0 {
		b.WriteString("Nenhum.\n")
	}
	for _, c := range r.NCCategories {
		fmt.Fprintf(&b, "- %s — rótulo %q\n", c.Code, c.Label)
	}

	b.WriteString("\n## Avisos\n\n")
	if len(r.Warnings) == 0 {
		b.WriteString("Nenhum.\n")
	}
	codes := make([]string, 0, len(byCode))
	for c := range byCode {
		codes = append(codes, c)
	}
	sort.Strings(codes)
	for _, c := range codes {
		fmt.Fprintf(&b, "### %s (%d)\n\n", c, len(byCode[c]))
		for _, w := range byCode[c] {
			loc := ""
			if w.QuestionKey != "" || w.ItemCode != "" {
				loc = fmt.Sprintf("[%s / %s] ", orDash(w.ItemCode), orDash(w.QuestionKey))
			}
			fmt.Fprintf(&b, "- %s%s\n", loc, w.Message)
		}
		b.WriteString("\n")
	}
	return b.String()
}

func writeSet(b *strings.Builder, vals []string) {
	if len(vals) == 0 {
		b.WriteString("Nenhum.\n")
		return
	}
	set := map[string]bool{}
	var u []string
	for _, v := range vals {
		if !set[v] {
			set[v] = true
			u = append(u, v)
		}
	}
	sort.Strings(u)
	for _, v := range u {
		fmt.Fprintf(b, "- %s\n", v)
	}
}

func hasOdometer(codes []string) bool {
	for _, c := range codes {
		if c == "odometer_km" {
			return true
		}
	}
	return false
}

func orDash(s string) string {
	if s == "" {
		return "-"
	}
	return s
}
