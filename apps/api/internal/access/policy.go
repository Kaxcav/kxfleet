package access

import (
	"encoding/json"
	"fmt"
	"sort"
)

// Document é o conteúdo de uma versão da política: só a DIFERENÇA em relação ao
// padrão do catálogo (tudo ligado). Chave ausente = ligada.
type Document struct {
	Modules map[string]bool `json:"modules,omitempty"`
}

// ParseDocument lê o jsonb gravado. Vazio/nulo = documento vazio.
func ParseDocument(raw []byte) (Document, error) {
	var d Document
	if len(raw) == 0 || string(raw) == "null" {
		return d, nil
	}
	if err := json.Unmarshal(raw, &d); err != nil {
		return Document{}, fmt.Errorf("access: documento ilegível: %w", err)
	}
	return d, nil
}

// Marshal serializa na forma normalizada (só chaves do catálogo desligadas), que
// é o que vai para o banco: dois documentos equivalentes viram o mesmo jsonb.
func (d Document) Marshal() []byte {
	n := d.Normalized()
	raw, err := json.Marshal(n)
	if err != nil { // map[string]bool nunca falha
		return []byte("{}")
	}
	return raw
}

// Normalized descarta o que não muda nada: valores `true` (padrão) e ids que não
// estão no catálogo (regra órfã de chave que saiu).
func (d Document) Normalized() Document {
	out := Document{}
	for id, v := range d.Modules {
		if _, ok := byID[id]; !ok || v {
			continue
		}
		if out.Modules == nil {
			out.Modules = map[string]bool{}
		}
		out.Modules[id] = false
	}
	return out
}

// explicit é o valor da chave no documento, com o padrão do catálogo (ligada).
func (d Document) explicit(id string) bool {
	if v, ok := d.Modules[id]; ok {
		return v
	}
	return true
}

// Effective devolve o valor efetivo de TODAS as chaves do catálogo: padrão
// (ligada), diferença do documento e parent_id (mãe desligada → filha desligada).
func Effective(doc Document) map[string]bool {
	out := make(map[string]bool, len(toggles))
	var eval func(id string, depth int) bool
	eval = func(id string, depth int) bool {
		if v, ok := out[id]; ok {
			return v
		}
		t := byID[id]
		v := doc.explicit(id)
		if v && t.ParentID != "" && depth < len(toggles) {
			v = eval(t.ParentID, depth+1)
		}
		out[id] = v
		return v
	}
	for _, t := range toggles {
		eval(t.ID, 0)
	}
	return out
}

// Change é uma diferença entre dois documentos, com rótulo e consequência do catálogo.
type Change struct {
	ToggleID    string
	Label       string
	From        bool
	To          bool
	Consequence string
}

// Diff lista, na ordem do catálogo, as chaves que mudaram de a para b.
// Considera o estado efetivo (desligar ou religar a mãe também registra as filhas dependentes no
// rascunho e no histórico) e preserva mudanças explícitas da filha quando a mãe segue desligada.
// Ids fora do catálogo são ignorados.
func Diff(a, b Document) []Change {
	effA, effB := Effective(a), Effective(b)
	var out []Change
	for _, t := range toggles {
		from, to := effA[t.ID], effB[t.ID]
		if from == to {
			expFrom, expTo := a.explicit(t.ID), b.explicit(t.ID)
			if expFrom == expTo {
				continue
			}
			from, to = expFrom, expTo
		}
		c := Change{ToggleID: t.ID, Label: t.Label, From: from, To: to}
		if to {
			c.Consequence = "Volta a funcionar; os dados guardados reaparecem."
		} else {
			c.Consequence = t.Consequence
		}
		out = append(out, c)
	}
	return out
}

// FieldError é um problema de validação apontando o campo do documento.
type FieldError struct {
	Field   string
	Message string
}

// Validate confere o documento: id desconhecido ou de núcleo é recusado (o tipo
// do valor já é garantido pelo decode para map[string]bool). Resultado ordenado.
func Validate(doc Document) []FieldError {
	var out []FieldError
	ids := make([]string, 0, len(doc.Modules))
	for id := range doc.Modules {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	for _, id := range ids {
		field := "document.modules." + id
		switch {
		case coreKeys[id]:
			out = append(out, FieldError{Field: field, Message: "função de núcleo: não pode ser ligada nem desligada pela central"})
		case byID[id].ID == "":
			out = append(out, FieldError{Field: field, Message: "chave desconhecida"})
		}
	}
	return out
}

// Policy é a política publicada já compilada (valor efetivo de todas as chaves),
// imutável e compartilhável entre requisições (cache por tenant+versão).
// O ponteiro nil significa "sem política": tudo ligado.
type Policy struct {
	version int
	eff     map[string]bool
}

// NewPolicy compila o documento da versão informada (0 = sem política publicada).
func NewPolicy(version int, doc Document) *Policy {
	return &Policy{version: version, eff: Effective(doc)}
}

// Version é a versão publicada (0 = sem política publicada).
func (p *Policy) Version() int {
	if p == nil {
		return 0
	}
	return p.version
}

// Enabled informa se a chave está efetivamente ligada. Id desconhecido (núcleo ou
// chave que saiu do catálogo) vale ligado.
func (p *Policy) Enabled(id string) bool {
	if p == nil {
		return true
	}
	v, ok := p.eff[id]
	return !ok || v
}

// Projection devolve uma cópia do valor efetivo de TODAS as chaves do catálogo.
func (p *Policy) Projection() map[string]bool {
	out := make(map[string]bool, len(toggles))
	for _, t := range toggles {
		out[t.ID] = p.Enabled(t.ID)
	}
	return out
}
