// Package rabbotimport converte a definição de um formulário da plataforma
// anterior (JSON) em um template do kxfleet (genapi.TemplateSchema), sem perda
// silenciosa: tudo o que não tem destino vira Warning com código estável.
//
// O pacote é puro: depende só da biblioteca padrão e do contrato gerado, não
// toca em banco nem em rede. A saída é determinística (mesma entrada, mesmo
// JSON byte a byte).
package rabbotimport
