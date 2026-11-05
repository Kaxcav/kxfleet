# E2E da fundação web

`pnpm --filter web test:e2e` inicia o Vite, executa `auth.setup.ts` e reutiliza `playwright/.auth/user.json` nos demais testes. A API é simulada nas rotas para manter a suíte determinística; nenhuma credencial real é usada. O estado de autenticação e os relatórios ficam fora do Git.
