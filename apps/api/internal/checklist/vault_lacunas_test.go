package checklist

import (
	"testing"

	"github.com/google/uuid"

	genapi "kxfleet/api/internal/gen/api"
)

func TestHideConfidentialMedia(t *testing.T) {
	schema := []byte(`{"sections":[{"code":"s","label":"S","items":[
		{"code":"foto","label":"Foto","type":"photo"},
		{"code":"foto_sig","label":"Foto sigilosa","type":"photo","confidential":true},
		{"code":"ass_sig","label":"Assinatura sigilosa","type":"signature","confidential":true},
		{"code":"foto_campo","label":"Foto marcada em campo","type":"photo"}]}]}`)
	labels := newSchemaLabels(schema)
	code := func(s string) *string { return &s }
	yes := true
	photos := []genapi.ChecklistPhoto{
		{Id: uuid.New(), ItemCode: code("foto"), ObjectKey: "k1"},
		{Id: uuid.New(), ItemCode: code("foto_sig"), ObjectKey: "k2"},
		{Id: uuid.New(), ItemCode: code("ass_sig"), ObjectKey: "k3"},
		{Id: uuid.New(), ItemCode: code("foto_campo"), ObjectKey: "k4"},
		{Id: uuid.New(), ObjectKey: "k5"}, // sem questão: fica
	}
	detail := &genapi.ChecklistDetail{
		Photos: photos,
		Items: []genapi.ChecklistItem{
			{SectionCode: "s", ItemCode: "foto", Photos: &[]genapi.ChecklistPhoto{photos[0]}},
			{SectionCode: "s", ItemCode: "foto_sig", Photos: &[]genapi.ChecklistPhoto{photos[1]}},
			{SectionCode: "s", ItemCode: "foto_campo", Confidential: &yes, Photos: &[]genapi.ChecklistPhoto{photos[3]}},
		},
	}
	removed := hideConfidentialMedia(detail, labels)
	if removed != 3 {
		t.Fatalf("esperava 3 arquivos escondidos, saíram %d", removed)
	}
	if len(detail.Photos) != 2 || detail.Photos[0].ObjectKey != "k1" || detail.Photos[1].ObjectKey != "k5" {
		t.Fatalf("fotos restantes erradas: %+v", detail.Photos)
	}
	if detail.Items[0].Photos == nil {
		t.Fatal("a foto da questão aberta deve continuar na questão")
	}
	if detail.Items[1].Photos != nil || detail.Items[2].Photos != nil {
		t.Fatal("as fotos das questões sigilosas não podem ficar nas questões")
	}
	// sem formulário (nil) só vale a marca da linha
	d2 := &genapi.ChecklistDetail{Photos: photos[:2]}
	if n := hideConfidentialMedia(d2, nil); n != 0 || len(d2.Photos) != 2 {
		t.Fatal("sem marca nem formulário nada some")
	}
}
