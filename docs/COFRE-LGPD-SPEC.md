# Cofre LGPD — especificação de implementação (req. 6/7/8 da Proposta B)

> Objetivo: transformar o "cofre LGPD" que hoje existe **só no browser** (`apps/web/src/lib/enterprise-lgpd.ts`,
> `features/shared/enterprise-excel-grid.tsx`) em um **cofre real no servidor**: marcação de campo
> sigiloso em qualquer checklist, cifra AES-256-GCM da resposta em repouso, revelação auditada
> (break-glass) e **Hard Gate DLP server-side** em toda exportação (PDF, XLSX e CSV).
>
> Escrito para implementação direta. Reaproveita o que já existe: a primitiva de cifra
> `internal/platform/auth/field.go`, o padrão `*_enc bytea`+`key_version` de `driver_profiles`,
> o `audit_log` e o `cmd/rotate-field-key`.

---

## 0. Por que refazer no servidor (o problema atual)

- A sanitização DLP e a "cifra" rodam no **cliente** (`enterprise-lgpd.ts` tem `ivHex/ciphertextHex/authTagHex`
  gerados no browser). Isso **não protege nada**: o payload bruto trafega e qualquer um com a sessão
  chama a API direto e lê o dado. O gate de exportação em JS é **burlável**.
- O schema **não tem** coluna de sigilo: `checklist_items(... value_number, value_text, severity ...)`
  (`0004_checklists.sql`) guarda a resposta **em claro**.
- Os export do servidor **não filtram** nada: `/export/checklists.xlsx` (`checklist/export.go`) e
  `/checklists/{id}/pdf` (`checklist/pdf.go`) renderizam `ValueText/ValueNumber` sem DLP. **CSV não existe** no servidor.
- Só `driver_profiles` tem cifra de campo real (`EncryptField`, `cnh_number_enc`).

**Princípio de projeto:** o dado sigiloso **nunca** é persistido em claro, **nunca** sai em export,
e **nunca** aparece mascarado-no-cliente-a-partir-do-claro. A máscara é o default do servidor; o claro
só é liberado por um endpoint de reveal com permissão + justificativa + auditoria.

---

## 1. Taxonomia (alinhada ao que o front já declara)

Reutilizar as 3 classificações já definidas em `enterprise-lgpd.ts` para o front trocar mock por API sem refazer labels:

| id | Base legal | Exemplos |
|---|---|---|
| `PII_ART5` | Art. 5º I / 7º V | CPF, CNH, telefone, endereço |
| `SENSITIVE_ART11` | Art. 11 | saúde, bafômetro, ocorrência médica, biometria |
| `OPERATIONAL_SECRET` | Art. 46 + política patrimonial | lacre de carga, senha de escolta, rota crítica, valor segurado |

Algoritmo fixo: **AES-256-GCM**, `key_version` (`k1`/`k2`…), nonce 12 B, integridade por **SHA-256 do claro**.

---

## 2. Contrato (OpenAPI) — mudanças

### 2.1 `TemplateItemDef` (nível 1 — marcação no construtor de template)
Adicionar ao schema de item (hoje: `code,label,type,required,severity,nc_category_code,photo_required_on_nok,blocks_vehicle_on_nok`):
```yaml
confidential:
  type: boolean
  default: false
classification:
  $ref: "#/components/schemas/LgpdClassification"   # enum novo: PII_ART5 | SENSITIVE_ART11 | OPERATIONAL_SECRET
```
`TemplateSchema` é **jsonb** na versão do template → **sem migration**; só regenerar contratos (`task gen`).
Regra de publish: `confidential=true` exige `classification` e `type ∈ {text, number, photo, signature}`
(não faz sentido cifrar `ok_nok`). Validar no publish (`catalog`/template version).

### 2.2 Nível 2 — marcação na execução (vistoriador marca resposta avulsa)
No `SyncItem` (ingestão) permitir override por item:
```yaml
confidential:
  type: boolean          # o app pode marcar em runtime mesmo que o template não marque
classification:
  $ref: "#/components/schemas/LgpdClassification"   # obrigatório se confidential=true
```
Efetivo = `template.confidential OR item.confidential`. `classification` efetiva = a do item, senão a do template.

### 2.3 `ChecklistItem` (leitura) — mascarado por padrão
```yaml
confidential: { type: boolean }
classification: { $ref: "#/components/schemas/LgpdClassification" }
masked: { type: boolean }                 # true quando o valor foi suprimido na resposta
value_text: { type: string, nullable: true }   # null quando confidential e não revelado
value_number: { type: number, nullable: true } # idem
value_sha256: { type: string }            # hex do claro — prova de integridade sem revelar
```
Placeholder de máscara (constante compartilhada): `•••••••••••• [SIGILOSO LGPD]`.

### 2.4 Endpoints novos
```yaml
POST /checklists/{id}/items/{itemCode}/reveal   # break-glass
  body: { justification: string (min 10) }
  200: { value_text?, value_number?, classification, revealed_at, expires_at }
  403: sem permissão lgpd:reveal_confidential
  422: justification ausente/curta

GET  /export/checklists.csv                      # paridade com .xlsx, já sanitizado
GET  /checklists/{id}/reveals                     # histórico de break-glass do checklist (auditoria)
```
`/export/checklists.xlsx` e `/checklists/{id}/pdf` **passam a aplicar DLP** (sem mudança de assinatura).

---

## 3. Modelo de dados (migration nova `0011_confidential_vault.sql`)

Não guardar o claro. Ajuste em `checklist_items` (tabela particionada por `completed_at`):
```sql
alter table checklist_items
  add column confidential   boolean not null default false,
  add column classification text,                                  -- null se não confidential
  add column value_enc       bytea,                                -- nonce‖ciphertext (AES-256-GCM)
  add column value_sha256    bytea,                                -- sha256 do claro (integridade)
  add column key_version     text;                                 -- chave usada (k1/k2)

-- invariante: confidential ⇒ value_text IS NULL AND value_number IS NULL AND value_enc IS NOT NULL
alter table checklist_items add constraint chk_confidential_vault check (
  (confidential = false) or
  (value_text is null and value_number is null and value_enc is not null
   and value_sha256 is not null and key_version is not null and classification is not null)
);
```
> A constraint é a garantia dura de que um item sigiloso **nunca** carrega o claro nas colunas abertas.

Break-glass: **reusar `audit_log`** (já é RLS + imutável). Opcionalmente uma view para consulta rápida:
```sql
create view confidential_reveals as
  select id, tenant_id, actor_user_id, target_id as checklist_id,
         diff->>'item_code' as item_code, diff->>'classification' as classification,
         diff->>'justification' as justification, ip, created_at
  from audit_log where action = 'lgpd.reveal_confidential';
```
RLS: `checklist_items` já está sob política por tenant (`0006_roles_rls.sql`); as colunas novas herdam. Nada a adicionar além de incluir a tabela da view na lista se necessário.

---

## 4. Criptografia (reaproveitar `platform/auth/field.go`, com AAD)

A primitiva atual sela `nonce‖ciphertext` **sem AAD** (`g.Seal(nonce, nonce, plaintext, nil)`). Para o
cofre, **vincular o ciphertext ao contexto** evita "confused deputy" (mover um blob cifrado de um item/
checklist para outro e revelar). Adicionar variantes com AAD, sem quebrar o uso de `driver_profiles`:
```go
// AAD canônico = tenant_id | checklist_id | item_code | classification  (bytes, separador 0x1f)
func EncryptFieldAAD(key, plaintext, aad []byte) ([]byte, error) // g.Seal(nonce, nonce, plaintext, aad)
func DecryptFieldAAD(key, data, aad []byte) ([]byte, error)      // g.Open(nil, nonce, ct, aad)
```
Chave e versão vêm da config já existente (`FIELD_KEY_K1_B64`, `FIELD_KEY_VERSION`). `value_sha256 = sha256(plaintext)`
guardado para provar integridade e permitir verificação sem revelar.

---

## 5. Fluxo de ingestão (`internal/checklist/ingest.go` + `compute.go`)

No `POST /sync/batches`, ao **aceitar** um checklist, para cada item:
1. Resolver `confidential`/`classification` efetivos (template da versão ∪ marcação do item).
2. Se **não** confidential → caminho atual (grava `value_text`/`value_number`).
3. Se confidential:
   - `plain := value_text` (ou formatação canônica de `value_number`).
   - `aad := tenant|checklist_id|item_code|classification`.
   - `value_enc := EncryptFieldAAD(fieldKey, plain, aad)`; `value_sha256 := sha256(plain)`; `key_version := cfg.FieldKeyVersion`.
   - Gravar `confidential=true, classification, value_enc, value_sha256, key_version`, e `value_text=NULL, value_number=NULL`.
4. **Hash do payload (`payload_hash`) continua sobre o JSON cru** recebido (decisão #15) — é calculado
   **antes** da cifra, então a prova de integridade do laudo não muda. A cifra é só persistência.
5. Fotos/assinaturas marcadas confidential: ver §8.

> `InsertChecklistItem` (`db/queries/checklist.sql`) ganha os 5 campos novos; `BulkInsertChecklistItems`
> (seed) idem (seed grava sempre não-confidential).

---

## 6. Leitura e máscara (`/checklists/{id}`, `checklist/checklists.go` + `mappers.go`)

- Mapear item confidential para: `masked=true`, `value_text=null`, `value_number=null`,
  `value_sha256=hex`, `classification` preenchida. **Nunca** decifrar aqui.
- O mobile/web mostram o placeholder e, se o usuário tem permissão, um botão "Revelar".

### Break-glass `POST /checklists/{id}/items/{itemCode}/reveal`
1. Exigir principal com capacidade `lgpd:reveal_confidential` (§7). Sem ela → 403.
2. `justification` obrigatória (mín. 10 chars) → senão 422.
3. Carregar item (RLS garante tenant/unit); recompor `aad`; `plain := DecryptFieldAAD(keyFor(key_version), value_enc, aad)`.
4. **Gravar auditoria** `audit_log(action='lgpd.reveal_confidential', target_type='checklist_item', target_id=checklist_id, diff={item_code, classification, justification, value_sha256}, ip, actor)`.
   Nunca gravar o claro na auditoria — só o `sha256`.
5. Responder o claro com `expires_at` curto (ex.: 5 min) e `Cache-Control: no-store`.
6. Rate-limit por ator (ex.: 30/h) e alerta opcional em volume anômalo (reaproveita motor de alertas).

Suporta rotação: `keyFor(version)` resolve k1/k2 (mapa de chaves em memória, carregado da config).

---

## 7. Permissão `lgpd:reveal_confidential`

- Os papéis atuais (`partner_admin, tenant_admin, manager, inspector, driver, viewer`) **não** bastam —
  reveal é permissão transversal e auditável. Adicionar uma **capability** explícita no principal.
- Fonte imediata: coluna/claim por membership (ex.: `memberships.capabilities text[]` ou flag
  `can_reveal_confidential`), concedida só a papéis admin/DPO por configuração do tenant.
- Futuro (SSO O365): mapear claim/grupo Entra → capability (amarra com a base "Hierarquia/ABAC" e "SSO O365").
- `httpx.Principal` ganha `HasCapability("lgpd:reveal_confidential")`.

---

## 8. Fotos e assinaturas sigilosas

- `checklist_photos`/assinatura guardam `object_key` no S3. "Confidential" aqui = **não emitir URL assinada**
  nos fluxos normais e nos export; o acesso passa pelo mesmo reveal (gera URL assinada curta + auditoria).
- Marcar a foto confidential pelo item a que pertence (`item_code`) — herda a flag do item.
- No PDF, foto confidential vira o placeholder de omissão (não embute a imagem).

---

## 9. Hard Gate DLP server-side (o ponto central dos req. 4/5/6)

Criar **um** sanitizador em Go, usado por **todos** os export, espelhando `dlpSanitizeRows` do front mas
como **única fonte de verdade**:
```go
// internal/checklist/dlp.go
const DLPRedacted = "[OMITIDO - DADO SIGILOSO PROTEGIDO PELA LGPD]"
// Para cada item/coluna confidential: substitui valor por DLPRedacted; conta colunas/células expurgadas.
func dlpSanitizeItems(items []ChecklistItem) (sanitized []ChecklistItem, redactedCells int)
```
Aplicar em:
- **PDF** (`pdf.go:addPDFItems`): item confidential → célula com `DLPRedacted` (nunca `ValueText`).
- **XLSX** (`export.go`): hoje é summary-only; ao adicionar colunas de item, passam pelo sanitizador.
- **CSV novo** (`/export/checklists.csv`): UTF-8 BOM, mesma sanitização.
- Carimbo de rastreabilidade: cada export grava `audit_log(action='lgpd.export_sanitized', diff={format, rows, redacted_cells})` com o ator — o "carimbo do usuário exportador" que a Proposta B exige.

> O front (`enterprise-excel-grid.tsx`) deixa de ser o gate: continua como UX (badges, preview mascarado,
> botões), mas quem garante a supressão é o servidor. O `enterprise-lgpd.ts` vira helper de **exibição**,
> sem cifra no cliente.

---

## 10. Rotação de chave (`cmd/rotate-field-key`)

Hoje rotaciona só `driver_profiles`. Estender para `checklist_items` confidential:
- Selecionar `where confidential and key_version = OLD` (cuidado: tabela particionada e grande →
  rotacionar em lotes por partição/keyset, `for update skip locked`).
- `plain := DecryptFieldAAD(oldKey, value_enc, aad)`; `value_enc := EncryptFieldAAD(newKey, plain, aad)`; `set key_version=NEW`.
- Dry-run por padrão (igual ao atual), `-apply` em tx por lote. AAD é o mesmo (não muda com a chave).

---

## 11. Casos de borda / invariantes

- **Aceite parcial** (decisão #15/#19): item sigiloso inválido rejeita o item, não o batch; o válido cifra normal.
- **Integridade**: `payload_hash` é pré-cifra; `value_sha256` prova o claro sem revelá-lo; reveal pode
  reconferir `sha256(plain)==value_sha256`.
- **Export cap** (1000 linhas) permanece; DLP roda após o fetch, antes do render.
- **Nunca logar o claro** (Sentry já tem scrub; reveal usa `no-store`, sem breadcrumb de corpo).
- **Erasure/retenção**: retenção por `settings.retention_days` já existe; erasure do titular apaga
  `value_enc` (dado some com a chave implicitamente se a chave for destruída — crypto-shredding opcional).
- **Migração de dados existentes**: checklists já gravados em claro não são "sigilosos" retroativamente;
  se precisar, um backfill marca e cifra por template — tratar como tarefa separada.

---

## 12. Testes de aceite (o que prova que está pronto)

1. Item marcado confidential no template → ingestão grava `value_enc` e **`value_text IS NULL`**; a
   constraint `chk_confidential_vault` barra qualquer gravação em claro.
2. `GET /checklists/{id}` devolve `masked=true` e nunca o claro, mesmo para tenant_admin, sem reveal.
3. `reveal` sem capability → 403; sem justificativa → 422; com ambos → claro + **1 linha** em `audit_log`
   com `sha256`, sem o claro.
4. PDF/XLSX/CSV de um checklist com item sigiloso → valor = `DLPRedacted`; `audit_log` ganha
   `lgpd.export_sanitized` com contagem.
5. Isolamento: mover `value_enc` de um item para outro (AAD diferente) → `DecryptFieldAAD` falha (GCM auth).
6. Rotação `k1→k2` reencripta `checklist_items` confidential e mantém o reveal funcionando.
7. Chave ausente/errada → boot falha claro (config) e reveal retorna erro, nunca claro parcial.

---

## 13. Arquivos tocados (resumo)

| Camada | Arquivo | Mudança |
|---|---|---|
| Contrato | `packages/contracts/openapi.yaml` | `LgpdClassification`, campos em `TemplateItemDef`/`SyncItem`/`ChecklistItem`, 3 endpoints; `task gen` |
| DB | `apps/api/db/migrations/0011_confidential_vault.sql` | colunas + constraint + view |
| DB queries | `apps/api/db/queries/checklist.sql` | `InsertChecklistItem` (+5 campos), reveal select, reveal-history |
| Cripto | `apps/api/internal/platform/auth/field.go` | `EncryptFieldAAD`/`DecryptFieldAAD`, `keyFor(version)` |
| Ingestão | `apps/api/internal/checklist/{ingest,compute,mappers}.go` | cifra na aceitação + máscara na leitura |
| Reveal | `apps/api/internal/checklist/reveal.go` (novo) | endpoint break-glass + auditoria |
| DLP | `apps/api/internal/checklist/dlp.go` (novo), `export.go`, `pdf.go` | sanitizador único + CSV |
| Permissão | `apps/api/internal/platform/httpx` + memberships | capability `lgpd:reveal_confidential` |
| Rotação | `apps/api/cmd/rotate-field-key/main.go` | incluir `checklist_items` confidential |
| Front | `enterprise-lgpd.ts`, `enterprise-excel-grid.tsx`, `checklist-detail-page.tsx`, `template-editor-page.tsx` | trocar mock/cifra-cliente por chamadas reais + botão Revelar |

**Esforço estimado:** backend ~55–70 h (migration+cripto+ingestão+reveal+DLP+rotação+testes),
front ~15–20 h (ligar template editor, detalhe e grids ao servidor). A Proposta B orça o bloco
6/7/8 em 115 h — coerente, pois inclui o front dos grids e a UI de auditoria.

---

## 14. Dependências com outras bases

- **SSO O365 (2.1)**: o mapeamento claim/grupo → `lgpd:reveal_confidential` fecha o ciclo IAM; até lá,
  a capability é concedida por configuração do tenant.
- **Hierarquia/ABAC (2.3)**: quando existir Depto/Setor, a visibilidade do campo sigiloso e o direito de
  reveal podem ser recortados por atributo além do papel. O cofre já fica pronto para isso (capability no principal).
- **Grids/Export (4/5/6)**: o sanitizador §9 é a peça que torna o grid "hard gate" de verdade.
```
