# KxFleet — Análise completa: módulos do app antigo e bases que faltam

> Cruzamento entre (a) a **engenharia reversa do app antigo (Rabbot v3)** em
> `docs/referencia/rabbot-arquitetura.md`, (b) a **Proposta B** (`docs/…/Proposta-B…docx`:
> "19 módulos 100% prontos" + 8 requisitos enterprise) e (c) **o que existe de fato no repositório**.
>
> Conclusão curta: o **marketing diz 19 módulos + 8 pilares prontos**; o **código tem o núcleo de
> vistorias real e a maioria dos "módulos" como UI sem backend**. Vários requisitos enterprise
> (O365, hierarquia 4 níveis, cofre LGPD de respostas, DLP de exportação, módulos de IA) **existem só
> como tela** ou **stub** — não têm persistência nem lógica no servidor. Isto complementa
> `docs/PLUG-AND-PLAY.md` (que trata da remoção de demo e do que conectar).

---

## 1. Inventário do app antigo (Rabbot v3) → estado no KxFleet novo

Microfrontends/rotas observados no bundle do app antigo (`rabbot-arquitetura.md` §5) e o status real aqui:

| Módulo antigo (remote) | Rota antiga | Equivalente novo | Backend real? | Situação |
|---|---|---|---|---|
| `mf-indicators` (Power BI) | `/indicators` | BI & Indicadores | **Sim** (`/dashboards/{id}/query`, widgets fixos) | Real, mas é painel fixo — **não** é o "BI Studio" self-service da proposta |
| `mf-dashboard` / historical | `/dashboard`, `/historical-overview` | Hoje + Visão histórica | Parcial (`/today` real; visão histórica mista) | Hoje real; visão histórica tem blocos mock |
| `mf-daily-management` | `/gestao-diaria` | Gestão diária (Kanban) | Parcial | Parte real, parte array hardcoded |
| `mf-acquisition` + `mf-budgeting` | `/acquisition`, `/budgeting` | Aquisições P2P | **Não** | UI mock, sem endpoint |
| `mf-stock` | `/stock` | Almoxarifado | **Não** | UI mock |
| `mf-operation-data` | `/operation-data` | Dados da operação | Parcial | Parte real |
| `mf-orchestrator` | `/orchestrator` | Orquestrador (DAG/Node Flow) | **Não** | UI mock; canvas não persiste |
| `mf-settings` / `mf-users` / `mf-worker` | `/settings*` | Cadastros + Config | Parcial | Usuários/unidades reais; **workers/motoristas** sem módulo próprio (só `driver-profile` no user) |
| `mf-services` | `/services` | Serviços e OS | Parcial | Work-order existe (`/nonconformities/{id}/work-order`); módulo OS completo não |
| `mf-financial` | `/financial` | Conciliação NF (3-way) | **Não** | UI mock |
| `mf-parts` | `/parts` | Peças | Parcial | Lista veículos real; catálogo de peças mock |
| `mf-budgeting` (distribuidor) | `/distributor-portal` | Portal distribuidor | **Não** | UI mock |
| `mf-preventive` | `/preventive` | Preventiva | **Não** | UI mock; sem agendamento/cadência no servidor |
| `mf-customer-admin` | `/home` | — | — | admin de cliente do antigo; não replicado |
| `mf-forms` | `/forms` | Templates & Sigilo | **Sim** (`/templates*`) | Builder de template real; "sigilo" (campo confidencial) é só UI (ver §3) |
| Portais externos (2FA) | previews/ext | Portal externo | Parcial (`public/ext-portal-page.tsx`) | A proposta cita "5 portais externos c/ 2FA"; existe 1 página pública |

**Resumo:** dos ~18 remotes do app antigo, **~6 têm backend real** (indicators, today, templates, users/units, checklists, NC/work-order), **~5 são parciais** e **~7 são UI mock sem servidor** (aquisições, almoxarifado, orquestrador, financeiro, portal distribuidor, preventiva, IA visual).

---

## 2. Modelo de dados do antigo vs. novo (bases que faltam)

Do modelo semântico Power BI e dos modelos Rabbot (`rabbot-arquitetura.md` §7 e §10):

- O antigo tem **`Cavalo`/`Carreta`** (trator + reboque), empresa, placa, frota, local, falhas (`dFalhas`),
  medidas de índice de falha, tempo entre checklists. **O novo cobre** isso (vehicles com kind trailer,
  checklist_items, NCs, agregados diários). ✔
- **Hierarquia organizacional:** o antigo expõe `tenant { parents[] }`, `profiles[]`, e a proposta exige
  **Grupo/Holding → Empresa (CNPJ) → Departamento → Setor → Unidade/Filial** com ABAC. **O novo só tem
  `tenant → units`** (`0002_identity.sql`: `units(tenant_id, code, name, …)`; sem tabela de departamento/
  setor, sem árvore de empresas). **➜ base faltante: modelo de organização multinível + ABAC.**
- **Workers/motoristas como entidade:** o antigo tem `mf-worker` e `driverLicense`/`accessKind`. O novo
  guarda `driver-profile` dentro de `users`, sem módulo de colaboradores/CNH/jornada. **➜ possível base faltante.**
- **Campo sigiloso/confidencial:** **não existe coluna** de classificação/sigilo em `checklist_items`
  nem cofre de resposta (`0004_checklists.sql`). Só `driver_profiles` usa cifra de campo (`FIELD_KEY`).
  **➜ base faltante (ver §3).**

---

## 3. Os 8 pilares enterprise da Proposta B — real × só-UI × stub

Evidência no código. **"Só-UI" = existe tela mas o servidor não implementa/garante.**

| # | Pilar (Proposta B) | Estado real | Evidência |
|---|---|---|---|
| 2.1 | **SSO O365 (OIDC/SAML/SCIM + claims)** | **STUB 501** | `/auth/entra/start` e `/auth/entra/callback` retornam `501 not_implemented` (`identity/handlers.go:273`). Login real é e-mail/senha. SCIM/SAML inexistentes. `users.auth` já tem campos `entra_oid`/`entra_tenant_id` reservados |
| 1/2.2 | **White-label OKLCH + layout/densidade** | **Real** | `branding.ts` (OKLCH + contraste WCAG), `/tenant/logo/presign`, densidade na UI |
| 2.3 | **Hierarquia Empresa→Depto→Setor→Unidade + ABAC/RLS** | **Parcial (só tenant→unit)** | `0002_identity.sql` só tem `units`; RLS por tenant/unit existe (`0006_roles_rls.sql`), mas **sem** depto/setor/empresa-CNPJ nem ABAC por atributo |
| 2.4 | **BI Studio self-service + NLQ + detecção de anomalia + DLP** | **Só-UI / inexistente** | `/dashboards/{id}/query` são **widgets fixos** por id; não há construtor, nem NLQ, nem motor de anomalia no servidor |
| 2.5 | **Node Flow canvas (orquestrador) com travas/SLA** | **Só-UI (mock)** | `modulos/orquestrador-page.tsx` sem persistência; nenhum endpoint de fluxo/estado/bloqueio por etapa |
| 3 | **Console/bateria de testes de segurança na plataforma** | **Só-UI** | não há runner de testes AppSec exposto por API; existe k6 e testes Go no CI, não "na plataforma" |
| 4/5/6 | **Grids Excel + export PDF/XLSX/CSV com Hard Gate DLP** | **DLP só no cliente** | sanitização em `enterprise-lgpd.ts` + `enterprise-excel-grid.tsx` (browser). Servidor: `/export/checklists.xlsx` e `/checklists/{id}/pdf` **sem** DLP; **CSV não tem endpoint** (Blob no browser). Logo o "hard gate" é burlável |
| 7/8 | **Campo sigiloso em todo checklist + cofre AES-256-GCM + break-glass auditado** | **Só-UI / schema ausente** | `checklist_items` **não tem** coluna de sigilo/classificação; sem endpoint de "revelar" com justificativa; cifra de campo só em `driver_profiles`. A trilha de auditoria existe, mas não registra break-glass de resposta |

> Importante: a Proposta B lista estes 8 como **"customização remanescente" (736 h)** — ou seja, a
> própria proposta admite que **não estão prontos**. O commit `feat(enterprise)` adicionou **as telas**
> (BI Studio, DAG, grids, cofre LGPD), não o backend. A análise acima confirma isso item a item.

---

## 4. Módulos de IA (o que você destacou) — tudo pendente

A Proposta B anuncia três frentes de IA; **nenhuma tem backend/modelo**:

1. **IA Visual (inspeção por imagem):** `modulos/ia-inspecao-page.tsx` é mock. Não há pipeline de
   visão computacional (detecção de avaria em foto, OCR de placa/hodômetro, classificação de peça).
   Precisaria de: serviço de inferência (modelo próprio ou API de visão), fila de processamento das
   fotos já salvas no S3, schema de resultados (bbox/score/classe) e revisão humana.
2. **NLQ (consulta em linguagem natural sobre os checklists):** anunciado no BI Studio; inexistente.
   Precisaria de: tradução NL→consulta (sobre os agregados), guarda de segurança (não pode gerar SQL
   livre em dados multi-tenant) e bloqueio de campos sigilosos no resultado.
3. **Detecção de anomalia estatística:** "pico de reprovação de freio no setor X", "preenchimento
   suspeito em tempo incompatível". Inexistente. Precisaria de: baseline por categoria/setor/operador,
   z-score/EWMA sobre os agregados diários (que já existem: `agg_*_daily`), e emissão como alerta
   (o motor de alertas já existe — dá para acoplar como novo tipo de regra).

> Boa notícia: (3) é o de menor esforço porque os **agregados diários já estão prontos** e o
> **motor de alertas já existe** — é um novo tipo de regra, não uma stack nova.

---

## 5. Bases faltantes priorizadas (o que construir para "ficar completo")

Ordem por valor × dependência (P0 = destrava o discurso enterprise; P2 = diferencial):

**P0 — fundações que a venda já promete e o servidor não garante**
1. **Cofre LGPD server-side (req. 6/7/8):** coluna de classificação em template item + resposta,
   cifra AES-256-GCM da resposta sigilosa, endpoint de reveal com justificativa + auditoria break-glass,
   e **DLP no servidor** nos export (XLSX/PDF/CSV) — o gate não pode viver no browser.
2. **SSO O365 (req. 2.1):** implementar `/auth/entra/*` (OIDC+PKCE), provisionamento SCIM e
   mapeamento grupo→papel; usar os campos `entra_oid`/`entra_tenant_id` já reservados.
3. **Hierarquia organizacional 4 níveis + ABAC (req. 2.3):** tabelas de empresa(CNPJ)/departamento/
   setor, FKs em users/vehicles/templates, e recorte por atributo além do RLS por tenant/unit.

**P1 — módulos operacionais que o app antigo tinha e aqui são mock**
4. Preventiva (cadência/agendamento no servidor), Serviços/OS completo, Peças (catálogo), Almoxarifado
   (estoque/movimentação), Aquisições P2P, Conciliação NF 3-way, Portal distribuidor, Orquestrador
   (persistência do fluxo + travas por etapa). Decidir quais entram no MVP e quais viram "roadmap".
5. BI Studio self-service (req. 2.4) por cima do `/dashboards/query`.

**P2 — IA (diferencial)**
6. Detecção de anomalia (reaproveita `agg_*_daily` + motor de alertas) — **menor esforço, começar por aqui**.
7. NLQ sobre agregados (com guarda de sigilo).
8. IA Visual (pipeline de visão sobre as fotos do S3).

---

## 6. Próximos passos

- Aguardando os **documentos adicionais** que você vai enviar — vou cruzar com esta matriz e detalhar
  schema/contratos/esforço por base faltante.
- Esta análise fica em `docs/ANALISE-MODULOS-FALTANTES.md`; a remoção de demo e o "o que conectar"
  estão em `docs/PLUG-AND-PLAY.md`. As duas juntas são a base do roadmap de "produto completo + plug-and-play".
