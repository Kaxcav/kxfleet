package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

const formA = `{"id":"A","title":"Formulário Teste","questions":[
 {"index":1,"key":"k1","title":"Nome","type":"SHORT_TEXT","targetQuestionId":"k2","updateCustomFieldId":"meu_campo"},
 {"index":2,"key":"k2","title":"Voltar","type":"SHORT_TEXT","targetQuestionId":"k1"},
 {"index":3,"key":"k3","title":"Foto","type":"PHOTO","config":{"extra":1}}]}`

func TestCLIDiretorio(t *testing.T) {
	in, out := t.TempDir(), filepath.Join(t.TempDir(), "sub", "saida")
	write(t, in, "a.json", formA)
	write(t, in, "b.json", `{"items":[{"id":"B1","title":"Formulário Teste","questions":[]},{"id":"B2","title":"Outro","questions":[{"index":1,"title":"X","type":"EMAIL"}]}]}`)
	write(t, in, "_ignorado.json", `isto nem é JSON`)
	write(t, in, "leiame.txt", `nada`)
	var so, se bytes.Buffer
	if code := run([]string{"-in", in, "-out", out}, &so, &se); code != 0 {
		t.Fatalf("código %d; stderr=%s", code, se.String())
	}
	for _, f := range []string{"formulario_teste.template.json", "formulario_teste_2.template.json", "outro.template.json", "formulario_teste.report.md", "outro.report.md"} {
		if _, err := os.Stat(filepath.Join(out, f)); err != nil {
			t.Errorf("faltou %s: %v", f, err)
		}
	}
	data, _ := os.ReadFile(filepath.Join(out, "formulario_teste.template.json"))
	var tf struct {
		Name, Kind string
		Schema     struct {
			Sections []struct {
				Code  string
				Items []struct{ Code, Type string }
			}
		}
	}
	if err := json.Unmarshal(data, &tf); err != nil {
		t.Fatal(err)
	}
	if tf.Name != "Formulário Teste" || tf.Kind != "custom" || len(tf.Schema.Sections[0].Items) != 3 || !bytes.Contains(data, []byte("\n  ")) {
		t.Errorf("template gravado: %s", data)
	}
	rep, _ := os.ReadFile(filepath.Join(out, "formulario_teste.report.md"))
	for _, want := range []string{"# Formulário Teste", "Id de origem: A", "Saltos convertidos: 1", "Saltos descartados: 1", "- meu_campo", "### jump_dropped", "### unmapped_field", "- text: 2", "- photo: 1"} {
		if !strings.Contains(string(rep), want) {
			t.Errorf("relatório sem %q:\n%s", want, rep)
		}
	}
	if !strings.Contains(so.String(), "formulários convertidos: 3") || !strings.Contains(so.String(), "jump_dropped: 1") {
		t.Errorf("resumo:\n%s", so.String())
	}
}

func TestCLIArquivoInvalidoSaiCom1MasProcessaOsDemais(t *testing.T) {
	in, out := t.TempDir(), t.TempDir()
	write(t, in, "a_ruim.json", `{quebrado`)
	write(t, in, "b_bom.json", formA)
	var so, se bytes.Buffer
	if code := run([]string{"-in", in, "-out", out}, &so, &se); code != 1 {
		t.Fatalf("código %d, esperado 1", code)
	}
	if _, err := os.Stat(filepath.Join(out, "formulario_teste.template.json")); err != nil {
		t.Error("o arquivo bom deveria ter sido processado")
	}
	if !strings.Contains(se.String(), "a_ruim.json") {
		t.Errorf("stderr: %s", se.String())
	}
}

func TestCLIArquivoUnicoEUso(t *testing.T) {
	in, out := t.TempDir(), t.TempDir()
	write(t, in, "_x.json", formA)
	var so, se bytes.Buffer
	if code := run([]string{"-in", filepath.Join(in, "_x.json"), "-out", out}, &so, &se); code != 0 {
		t.Fatalf("código %d: %s", code, se.String())
	}
	if code := run([]string{"-in", in}, &so, &se); code != 2 {
		t.Errorf("sem -out deveria sair com 2, saiu %d", code)
	}
	if code := run([]string{"-in", filepath.Join(in, "nao_existe"), "-out", out}, &so, &se); code != 1 {
		t.Errorf("entrada inexistente deveria sair com 1, saiu %d", code)
	}
}
