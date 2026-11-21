# Login único com a Microsoft

Este roteiro é destinado ao administrador de TI da empresa cliente e ao operador do HyperFleet para ligar a entrada com conta corporativa Microsoft (Microsoft Entra ID / Office 365).

## 1. Para que serve

Permitir que os colaboradores da empresa entrem no site do HyperFleet com a conta de trabalho da Microsoft, sem senha separada no sistema, atribuindo automaticamente o perfil de acesso no HyperFleet de acordo com os grupos de segurança do usuário no Microsoft Entra ID.

## 2. Quem pode rodar

Este procedimento exige duas pessoas (ou uma pessoa com os dois acessos):

- **No portal da Microsoft (`https://entra.microsoft.com`):** administrador do diretório do cliente com papel *Administrador de Aplicativos* (*Application Administrator*), *Administrador de Aplicativos na Nuvem* (*Cloud Application Administrator*) ou *Administrador Global* para registrar o aplicativo, gerar o segredo e consultar os grupos.
- **No site do HyperFleet:** usuário com perfil **Administrador** da empresa (`tenant_admin`) ou **Administrador do parceiro** (`partner_admin`), que tem acesso à tela **Configurações → Login único (SSO)** (`/configuracoes/sso`).

## 3. Quanto custa

- **No HyperFleet:** não há custo adicional.
- **Na Microsoft:** a autenticação OpenID Connect (OIDC) e o envio de grupos no token (`id_token`) funcionam na licença gratuita **Microsoft Entra ID Free** que já acompanha qualquer assinatura corporativa do Microsoft 365 (até o limite padrão do Entra ID de 150 grupos por usuário no `id_token`). Não é exigida licença Entra ID P1 ou P2 para esse fluxo.

## 4. Passo a passo

### Passo 1 — Registrar o aplicativo no Microsoft Entra ID

1. Acesse o centro de administração do Microsoft Entra (`https://entra.microsoft.com`) com a conta de administrador de TI da empresa.
2. No menu lateral, abra **Identidade → Aplicativos → Registros de aplicativo** (*App registrations*) e clique em **Novo registro** (*New registration*).
3. Preencha:
   - **Nome:** `HyperFleet`
   - **Tipos de conta com suporte:** *Contas somente neste diretório organizacional (Locatário único / Single tenant)*.
   - **URI de redirecionamento (Endereço de retorno):** selecione a plataforma **Web** e informe o endereço da rota `/v1/auth/entra/callback` do servidor publicado.
     - No ambiente atual de demonstração:
       ```text
       https://hyperfleet-759835246302.southamerica-east1.run.app/v1/auth/entra/callback
       ```
     - Em produção com domínio próprio:
       ```text
       https://<endereco-do-sistema>/v1/auth/entra/callback
       ```
4. Clique em **Registrar**.
5. Na página **Visão geral** (*Overview*) do aplicativo recém-criado, copie e anote dois códigos:
   - **ID do aplicativo (cliente)** (*Application / client ID*);
   - **ID do diretório (locatário)** (*Directory / tenant ID*).

### Passo 2 — Gerar a chave secreta (Client Secret)

1. No menu do aplicativo no Entra ID, abra **Certificados e segredos** (*Certificates & secrets*) → aba **Segredos do cliente** (*Client secrets*) → **Novo segredo do cliente** (*New client secret*).
2. Informe uma descrição (por exemplo, `HyperFleet Producao`) e escolha a validade conforme a política da empresa (por exemplo, 12 ou 24 meses).
3. Clique em **Adicionar** e copie imediatamente a coluna **Valor** (*Value*) do segredo (não copie o *ID do segredo*). O valor só é exibido uma vez.

### Passo 3 — Configurar o envio de grupos e permissões no token

O HyperFleet valida o token em `apps/api/internal/platform/oidc/oidc.go` (`VerifyIDToken` e estrutura `Claims`) e exige a lista de grupos (`groups`), o identificador do diretório (`tid`), o identificador do objeto do usuário (`oid`), o nome (`name`) e o e-mail verificado (`email` e `email_verified`). O vínculo de perfil em `apps/api/internal/identity/sso_provision.go` (`mapGroupsToRoles`) é de negação por padrão: quem não estiver em nenhum grupo mapeado recebe HTTP 403 (`ErrNoRoleMapped`).

1. No menu do aplicativo no Entra ID, abra **Configuração de token** (*Token configuration*) → **Adicionar declaração de grupos** (*Add groups claim*).
2. Marque **Grupos de segurança** (*Security groups*) — ou *Grupos atribuídos ao aplicativo*, se a empresa preferir controlar quem vê o aplicativo.
3. Em **Personalizar propriedades de token por tipo → ID**, mantenha o formato padrão **ID do grupo** (*Group ID*, que envia o *Object ID* em formato UUID na declaração `groups` do `id_token`) e clique em **Adicionar**.
4. Ainda em **Configuração de token**, clique em **Adicionar declaração opcional** (*Add optional claim*), selecione o tipo de token **ID**, marque a opção de endereço de e-mail (`email`) e salve.
5. Em **Permissões de API** (*API permissions*), confirme que as permissões delegadas `openid`, `profile` e `email` do Microsoft Graph estão presentes e clique em **Conceder consentimento do administrador** (*Grant admin consent*) para evitar telas de permissão individual no primeiro acesso de cada colaborador.
6. No menu lateral do Entra ID, abra **Grupos → Todos os grupos**, localize os grupos que terão acesso ao HyperFleet e anote o **ID do objeto** (*Object ID*, no formato `00000000-0000-0000-0000-000000000000`) de cada grupo.

### Passo 4 — Conferir as variáveis que o servidor lê

Os dados de cada empresa (Directory ID, Client ID, Client Secret, Redirect URI e grupos) ficam salvos no banco de dados (`tenant_sso_config`), e não em variáveis de ambiente do servidor. Porém, o servidor (`apps/api/internal/platform/config/config.go`) lê cinco variáveis de ambiente que precisam estar corretas para o login único funcionar:

| Variável em `apps/api/internal/platform/config/config.go` | Como o login único a usa |
|---|---|
| `FIELD_KEY_K1_B64` (e `FIELD_KEY_VERSION`, padrão `k1`) | Chave de 32 bytes em base64 usada por `SealClientSecret` e `OpenClientSecret` (`apps/api/internal/identity/sso_config.go`) para cifrar e decifrar o `client_secret` no banco com contexto vinculado à empresa e ao aplicativo (`SSOSecretAAD` em `apps/api/internal/platform/auth/field.go`). |
| `REDIS_URL` | Guarda o estado temporário da tentativa (`sso:state:<state>`, com `nonce` e verificador PKCE por 10 minutos em `apps/api/internal/identity/sso.go`) e a sessão criada após o retorno da Microsoft. |
| `SESSION_SECRET` | Assina o cookie de sessão `kx_session` entregue ao navegador no final de `EntraCallback`. |
| `WEB_ORIGIN` | Endereço para onde o servidor redireciona o navegador depois que o login da Microsoft termina (`EntraCallback` em `apps/api/internal/identity/sso.go`). Deve ser exatamente o endereço público do site. |
| `PUBLIC_API_URL` (e `VITE_API_URL` na construção do site) | Define a base usada pela tela **Configurações → Login único (SSO)** (`apps/web/src/features/configuracoes/sso-page.tsx`) para sugerir o endereço de retorno padrão `<PUBLIC_API_URL>/v1/auth/entra/callback`. |

No ambiente publicado no Cloud Run (`deploy/gcp/service.tpl.yaml`), todas essas variáveis já estão preenchidas.

### Passo 5 — Cadastrar os dados na tela do HyperFleet

1. Entre no site do HyperFleet com uma conta de **Administrador** da empresa e abra **Configurações → Login único (SSO)** (`/configuracoes/sso`).
2. No quadro **Dados de conexão com a Microsoft**:
   - Ative o interruptor **Ligar o login único**.
   - **Código do diretório (Directory ID):** cole o *ID do diretório (locatário)* anotado no Passo 1.
   - **Código do aplicativo (Client ID):** cole o *ID do aplicativo (cliente)* anotado no Passo 1.
   - **Chave secreta (Client Secret):** cole o *Valor* do segredo gerado no Passo 2.
   - **Endereço de retorno (Redirect URI):** confirme que é idêntico ao cadastrado no Passo 1 (`https://<endereco-do-sistema>/v1/auth/entra/callback`).
   - **Endereço do emissor (opcional):** deixe em branco para o servidor usar o padrão da Microsoft (`DefaultIssuer` em `apps/api/internal/identity/sso_config.go`: `https://login.microsoftonline.com/<entra_tenant_id>/v2.0`).
   - **Domínios de e-mail permitidos:** informe os domínios corporativos separados por vírgula (por exemplo, `empresa.com.br, filial.com.br`). Apenas contas com e-mail verificado nesses domínios podem vincular automaticamente um usuário já existente por e-mail (`emailDomainAllowed` em `apps/api/internal/identity/sso_provision.go`).
3. No quadro **Perfis por grupo da Microsoft**, clique em **Adicionar grupo** para cada grupo anotado no Passo 3:
   - cole o **Código do grupo na Microsoft (Object ID)**;
   - escolha o **Perfil no sistema** correspondente (`tenant_admin` / Administrador, `manager` / Gestor, `inspector` / Vistoriador, `driver` / Condutor ou `viewer` / Consulta). O perfil `partner_admin` nunca é concedido por login único.
4. Clique em **Salvar**. A tela mostrará os selos **Ligado** e **Chave secreta configurada**.

## 5. Como saber que deu certo

1. **Teste rápido pelo terminal (sem navegador):** consulte a rota de início `/v1/auth/entra/start` informando o identificador curto (`slug`) da empresa (por exemplo, `translog` na demonstração):

   ```sh
   curl -i "https://hyperfleet-759835246302.southamerica-east1.run.app/v1/auth/entra/start?tenant=translog"
   ```

   O servidor deve responder `HTTP/2 302` com um cabeçalho `Location: https://login.microsoftonline.com/<directory-id>/oauth2/v2.0/authorize?...` contendo `client_id`, `redirect_uri`, `state`, `nonce` e code_challenge (PKCE).
2. **Teste completo na tela:**
   - Abra uma janela anônima do navegador no endereço do HyperFleet (`/login`).
   - Acione a entrada com Microsoft informando o identificador da empresa.
   - Autentique-se na tela da Microsoft com um usuário que pertença a um dos grupos mapeados no Passo 5.
   - Confirme que a Microsoft devolve o navegador para `/v1/auth/entra/callback` e que o sistema abre logado na empresa, com o perfil correspondente ao grupo.
3. **Conferência na auditoria:** em **Configurações → Auditoria**, confirme que apareceu o registro com a ação `auth.sso_login` contendo `oid`, `tid` e `groups` do usuário.

## 6. Como desfazer

1. No site do HyperFleet, entre com uma conta de administrador por e-mail e senha, abra **Configurações → Login único (SSO)** (`/configuracoes/sso`), desligue o interruptor **Ligar o login único** e clique em **Salvar**. A rota `/v1/auth/entra/start` passará a responder `404` imediatamente e apenas o login por e-mail e senha ficará ativo.
2. No portal do Microsoft Entra ID (**Identidade → Aplicativos → Registros de aplicativo → HyperFleet**), apague o segredo em **Certificados e segredos** ou exclua o registro do aplicativo.
