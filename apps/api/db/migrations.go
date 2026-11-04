// Package db expõe as migrations goose embutidas no binário.
package db

import "embed"

// Migrations contém os arquivos SQL de db/migrations (goose, Parte 8.3).
//
//go:embed migrations/*.sql
var Migrations embed.FS
