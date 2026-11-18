// Package rabbotimport converte a definição de um formulário da plataforma
// anterior (JSON) em um template do kxfleet (genapi.TemplateSchema), sem perda
// silenciosa: tudo o que não tem destino vira Warning com código estável.
//
// A conversão (Convert/Check) é pura: depende só da biblioteca padrão e do
// contrato gerado, não toca em banco nem em rede, e a saída é determinística
// (mesma entrada, mesmo JSON byte a byte). A carga no banco do tenant fica em
// apply.go (Apply), isolada da conversão.
package rabbotimport
