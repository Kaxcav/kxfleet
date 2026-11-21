# Runbooks operacionais

Antes de qualquer intervenção, confirme ambiente, backup, janela e autorização. URLs administrativas, tokens e chaves ficam somente no cofre/ambiente; anexe IDs, contagens e resultados aos incidentes, nunca segredos ou PII.

- [Restaurar o Postgres](restaurar-banco.md): seleção de dump, restauração atômica em banco vazio, validação, cutover e evidência real.
- [Ensaio de restauração do backup](ensaio-restauracao.md): teste automatizado (`deploy/gcp/ensaio-restauracao.sh`) do backup do Cloud SQL em instância temporária, conferência de contagens e remoção.
- [Alerta de queda e monitoramento](alerta-queda.md): verificação externa em `/healthz` e alerta por e-mail no Cloud Monitoring (`deploy/gcp/alerta-queda.sh`), além de ativação do Sentry (`SENTRY_DSN` e `VITE_SENTRY_DSN`).
- [Login único com a Microsoft](login-microsoft.md): registro do aplicativo no Microsoft Entra ID, segredo, grupos, variáveis do servidor e cadastro em **Configurações → Login único (SSO)**.
- [Avisos no celular](avisos-no-celular.md): projeto EAS, credenciais FCM/APNs, `EXPO_ACCESS_TOKEN` e teste do botão **Receber avisos no celular**.
- [Envio de e-mail](envio-de-email.md): contratação do Resend, verificação de domínio, `RESEND_API_KEY`, `DEMO_MODE` e teste de convite e redefinição de senha.
- [Rotacionar chaves](rotacionar-chaves.md): JWT, cifra de campos com `key_version` e sessões web.
- [Refazer o seed da demo](reseed-demo.md): `cmd/seed` síncrono ou `POST /v1/demo/seed`, idempotência e logins.
- [Destravar consumidor](consumidor-travado.md): cursores, `consumer_applied`, dead letters e reprocessamento com guardas.
- [Reenviar notificações](reenviar-notificacoes.md): diagnóstico por canal e reenfileiramento transacional de falhas.
