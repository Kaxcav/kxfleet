// cmd/import-rabbot converte formulários da plataforma anterior (JSON) em
// templates do kxfleet, gravando <slug>.template.json e <slug>.report.md.
// Não grava em banco nem chama a API.
//
// Uso: import-rabbot -in <arquivo.json|diretório> -out <diretório>
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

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
	out := fs.String("out", "", "diretório de saída (criado se não existir)")
	if err := fs.Parse(args); err != nil {
		return 2
	}
	if *in == "" || *out == "" {
		fmt.Fprintln(stderr, "uso: import-rabbot -in <arquivo|diretório> -out <diretório>")
		return 2
	}

	files, err := listInputs(*in)
	if err != nil {
		fmt.Fprintln(stderr, "erro:", err)
		return 1
	}
	if err := os.MkdirAll(*out, 0o755); err != nil {
		fmt.Fprintln(stderr, "erro:", err)
		return 1
	}

	failed := false
	converted := 0
	byCode := map[string]int{}
	usedSlugs := map[string]bool{}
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
	if failed {
		return 1
	}
	return 0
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
	var fields []string
	var fixedCats []string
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
	writeSet(&b, fields)
	b.WriteString("\n## Categorias de NC exigidas (devem existir em nc_categories)\n\n")
	writeSet(&b, fixedCats)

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

func orDash(s string) string {
	if s == "" {
		return "-"
	}
	return s
}
