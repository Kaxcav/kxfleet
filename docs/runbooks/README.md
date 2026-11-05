# Runbooks operacionais

Antes de qualquer intervenção, confirme ambiente, backup, janela e autorização. URLs administrativas, tokens e chaves ficam somente no cofre/ambiente; anexe IDs, contagens e resultados aos incidentes, nunca segredos ou PII.

- [Restaurar o Postgres](restaurar-banco.md): seleção de dump, restauração atômica em banco vazio, validação, cutover e evidência real.
- [Rotacionar chaves](rotacionar-chaves.md): JWT, cifra de campos com `key_version` e sessões web.
- [Refazer o seed da demo](reseed-demo.md): `cmd/seed` síncrono ou `POST /v1/demo/seed`, idempotência e logins.
- [Destravar consumidor](consumidor-travado.md): cursores, `consumer_applied`, dead letters e reprocessamento com guardas.
- [Reenviar notificações](reenviar-notificacoes.md): diagnóstico por canal e reenfileiramento transacional de falhas.
