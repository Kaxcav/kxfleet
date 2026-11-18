// Package rabbotimport converte a definição de um formulário da plataforma
// anterior (JSON) em um template do kxfleet (genapi.TemplateSchema), sem perda
// silenciosa: tudo o que não tem destino vira Warning com código estável.
//
// A conversão (Convert/Check) é pura: depende só da biblioteca padrão e do
// contrato gerado, não toca em banco nem em rede, e a saída é determinística
// (mesma entrada, mesmo JSON byte a byte). A carga no banco do tenant fica em
// apply.go (Apply), isolada da conversão.
//
// Limite conhecido: o formato de entrada foi lido no código da plataforma
// anterior e os testes usam só exemplos montados à mão. O pacote nunca recebeu
// um formulário real, e a origem deixou de estar acessível em 2026-11-18. Não
// faz parte do caminho de implantação; serve se alguma empresa tiver guardado o
// JSON dos seus formulários. Ver docs/referencia/FONTES-E-LIMITES.md.
package rabbotimport
