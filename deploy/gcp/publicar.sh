#!/bin/sh
# Publica a demonstração do kxfleet no Google Cloud: um serviço no Cloud Run (site + API + cache
# + ponte para o banco), um banco Cloud SQL e um bucket para fotos e assinaturas.
#
# Uso (Git Bash, na raiz do repositório):   sh deploy/gcp/publicar.sh <fase>
# Fases, nesta ordem:  base  banco  papeis  restaurar  bucket  arquivos  segredos  imagens  servico  conferir
# Depois, uma vez:     cicd  (liga o GitHub para publicar a cada envio)
#
# Pré-requisitos: `gcloud auth login` feito, Docker Desktop aberto, a demonstração local montada
# (.demo-local/env.sh com os segredos locais e .demo-local/nuvem/kxfleet-demo.dump com o banco).
# Nenhum segredo é escrito neste arquivo nem impresso na tela: as senhas novas ficam em
# .demo-local/nuvem/senhas.sh (fora do git) e seguem para o Secret Manager.
set -eu
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
# No Git Bash, caminhos como /dados não podem ser convertidos ao chamar o Docker; o gcloud, ao
# contrário, precisa da conversão. Por isso a trava vale só para o Docker.
D="env MSYS_NO_PATHCONV=1 docker"

ROOT="$(cd "$(dirname "$0")/../.." && pwd -W 2>/dev/null || pwd)"
LOCAL="$ROOT/.demo-local"
NUVEM="$LOCAL/nuvem"
mkdir -p "$NUVEM"

PROJECT="${PROJECT:-kxfleet}"
REGION="${REGION:-southamerica-east1}"
SERVICE="${SERVICE:-hyperfleet}"
SQL_INSTANCE="${SQL_INSTANCE:-kxfleet-pg}"
SQL_TIER="${SQL_TIER:-db-g1-small}"
REPO="${REPO:-kxfleet}"
TAG="${TAG:-$(git -C "$ROOT" rev-parse --short HEAD)}"
GITHUB_REPO="${GITHUB_REPO:-Kaxcav/kxfleet}"

G="gcloud --project=$PROJECT --quiet"
PROJECT_NUMBER="$($G projects describe "$PROJECT" --format='value(projectNumber)')"
PUBLIC_URL="${PUBLIC_URL:-https://$SERVICE-$PROJECT_NUMBER.$REGION.run.app}"
BUCKET="${BUCKET:-kxfleet-arquivos-$PROJECT_NUMBER}"
RUN_SA="kxfleet-run@$PROJECT.iam.gserviceaccount.com"
SQL_CONNECTION="$PROJECT:$REGION:$SQL_INSTANCE"
REGISTRY="$REGION-docker.pkg.dev/$PROJECT/$REPO"
API_IMAGE="$REGISTRY/api:$TAG"
WEB_IMAGE="$REGISTRY/web:$TAG"

# Senhas novas do banco na nuvem: geradas uma vez e reaproveitadas nas execuções seguintes.
if [ ! -f "$NUVEM/senhas.sh" ]; then
  umask 077
  {
    echo "PG_OWNER_PASSWORD=$(openssl rand -hex 24)"
    echo "PG_API_PASSWORD=$(openssl rand -hex 24)"
    echo "PG_WORKER_PASSWORD=$(openssl rand -hex 24)"
    echo "PG_MIGRATE_PASSWORD=$(openssl rand -hex 24)"
  } > "$NUVEM/senhas.sh"
fi
. "$NUVEM/senhas.sh"

say() { printf '\n== %s\n' "$*"; }

# Guarda um valor no Secret Manager (cria o segredo se ainda não existe). O valor vem pela entrada.
put_secret() {
  name="$1"
  if ! $G secrets describe "$name" >/dev/null 2>&1; then
    $G secrets create "$name" --replication-policy=automatic >/dev/null
  fi
  $G secrets versions add "$name" --data-file=- >/dev/null
  echo "   segredo $name gravado"
}

# Ponte local até o banco na nuvem (para criar papéis e restaurar o dump a partir desta máquina).
proxy_up() {
  $D network inspect kxnuvem >/dev/null 2>&1 || $D network create kxnuvem >/dev/null
  $D rm -f kxnuvem-sql >/dev/null 2>&1 || true
  $D run -d --name kxnuvem-sql --network kxnuvem gcr.io/cloud-sql-connectors/cloud-sql-proxy:latest \
    --address=0.0.0.0 --port=5432 --token="$(gcloud auth print-access-token --quiet)" "$SQL_CONNECTION" >/dev/null
  sleep 5
}
proxy_down() { $D rm -f kxnuvem-sql >/dev/null 2>&1 || true; }
# psql/pg_restore de dentro de um contêiner postgres:17, como o dono do banco.
pg() {
  $D run --rm -i --network kxnuvem -e PGPASSWORD="$PG_OWNER_PASSWORD" -v "$(cd "$NUVEM" && pwd -W):/dados" postgres:17 "$@"
}

fase_base() {
  say "Serviços do Google Cloud"
  $G services enable run.googleapis.com sqladmin.googleapis.com artifactregistry.googleapis.com \
    secretmanager.googleapis.com storage.googleapis.com iam.googleapis.com iamcredentials.googleapis.com
  say "Repositório de imagens"
  $G artifacts repositories describe "$REPO" --location="$REGION" >/dev/null 2>&1 ||
    $G artifacts repositories create "$REPO" --repository-format=docker --location="$REGION" --description="Imagens do kxfleet"
  say "Conta de serviço do Cloud Run"
  $G iam service-accounts describe "$RUN_SA" >/dev/null 2>&1 ||
    $G iam service-accounts create kxfleet-run --display-name="kxfleet no Cloud Run"
  for role in roles/cloudsql.client roles/secretmanager.secretAccessor; do
    $G projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$RUN_SA" --role="$role" --condition=None >/dev/null
  done
  echo "   pronto"
}

fase_banco() {
  say "Banco Cloud SQL ($SQL_INSTANCE, $SQL_TIER) — leva de 5 a 10 minutos"
  if ! $G sql instances describe "$SQL_INSTANCE" >/dev/null 2>&1; then
    $G sql instances create "$SQL_INSTANCE" --database-version=POSTGRES_17 --edition=enterprise --tier="$SQL_TIER" \
      --region="$REGION" --availability-type=zonal --storage-type=SSD --storage-size=20GB --storage-auto-increase \
      --backup-start-time=06:00 --root-password "$PG_OWNER_PASSWORD"
  fi
  $G sql databases describe kxfleet --instance="$SQL_INSTANCE" >/dev/null 2>&1 ||
    $G sql databases create kxfleet --instance="$SQL_INSTANCE"
  $G sql users create kxfleet --instance="$SQL_INSTANCE" --password "$PG_OWNER_PASSWORD" >/dev/null 2>&1 ||
    $G sql users set-password kxfleet --instance="$SQL_INSTANCE" --password "$PG_OWNER_PASSWORD" >/dev/null
  $G sql instances describe "$SQL_INSTANCE" --format='value(state,settings.tier,databaseVersion)'
}

fase_papeis() {
  say "Papéis do banco (os mesmos três da aplicação)"
  proxy_up
  pg psql -h kxnuvem-sql -U kxfleet -d kxfleet -v ON_ERROR_STOP=1 -q \
    -v api="$PG_API_PASSWORD" -v worker="$PG_WORKER_PASSWORD" -v migrate="$PG_MIGRATE_PASSWORD" <<'SQL'
-- O dono das tabelas carrega dados e valida chaves em tabelas com isolamento forçado por empresa;
-- na máquina local ele é administrador do banco, aqui recebe só a dispensa dessas regras.
alter role kxfleet bypassrls;
select not exists (select 1 from pg_roles where rolname = 'kxfleet_api') as falta_api \gset
\if :falta_api
  create role kxfleet_api login password :'api';
\else
  alter role kxfleet_api login password :'api';
\endif
select not exists (select 1 from pg_roles where rolname = 'kxfleet_worker') as falta_worker \gset
\if :falta_worker
  create role kxfleet_worker login password :'worker' bypassrls;
\else
  alter role kxfleet_worker login password :'worker' bypassrls;
\endif
select not exists (select 1 from pg_roles where rolname = 'kxfleet_migrate') as falta_migrate \gset
\if :falta_migrate
  create role kxfleet_migrate login password :'migrate' createrole;
\else
  alter role kxfleet_migrate login password :'migrate' createrole;
\endif
select rolname, rolbypassrls, rolcreaterole from pg_roles where rolname like 'kxfleet%' order by 1;
SQL
  proxy_down
}

fase_restaurar() {
  say "Restaura o banco da demonstração local na nuvem"
  [ -f "$NUVEM/kxfleet-demo.dump" ] || { echo "falta $NUVEM/kxfleet-demo.dump"; exit 1; }
  proxy_up
  # --no-owner: tudo passa a ser do usuário kxfleet (como no banco local). Erros de itens que a
  # nuvem não permite (comentário em extensão) não interrompem; o resumo sai no fim.
  pg pg_restore -h kxnuvem-sql -U kxfleet -d kxfleet --no-owner --role=kxfleet --clean --if-exists -j 4 /dados/kxfleet-demo.dump 2>&1 | tail -15 || true
  pg psql -h kxnuvem-sql -U kxfleet -d kxfleet -At -c "select 'tabelas', count(*) from pg_tables where schemaname='public'" \
    -c "select 'checklists', count(*) from checklists" -c "select 'ordens de serviço', count(*) from service_orders" \
    -c "select 'chaves estrangeiras', count(*) from pg_constraint where contype = 'f'" \
    -c "select 'migração', max(version_id) from goose_db_version"
  proxy_down
}

fase_bucket() {
  say "Bucket de arquivos ($BUCKET)"
  $G storage buckets describe "gs://$BUCKET" >/dev/null 2>&1 ||
    $G storage buckets create "gs://$BUCKET" --location="$REGION" --uniform-bucket-level-access --public-access-prevention
  printf '[{"origin":["%s"],"method":["GET","PUT","HEAD"],"responseHeader":["*"],"maxAgeSeconds":3600}]' "$PUBLIC_URL" > "$NUVEM/cors.json"
  $G storage buckets update "gs://$BUCKET" --cors-file="$(cd "$NUVEM" && pwd -W)/cors.json" >/dev/null
  $G storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$RUN_SA" --role=roles/storage.objectAdmin >/dev/null
  if [ ! -f "$NUVEM/hmac.json" ]; then
    umask 077
    $G storage hmac create "$RUN_SA" --format=json > "$NUVEM/hmac.json"
  fi
  echo "   pronto"
}

fase_arquivos() {
  say "Copia fotos e assinaturas da demonstração local para o bucket"
  mkdir -p "$NUVEM/arquivos"
  $D run --rm --network kxfleet-central-de-controle_default -e AWS_ACCESS_KEY_ID=kxfleet -e AWS_SECRET_ACCESS_KEY=kxfleet-dev \
    -e AWS_DEFAULT_REGION=auto -v "$(cd "$NUVEM/arquivos" && pwd -W):/saida" amazon/aws-cli \
    --endpoint-url http://rustfs:9000 s3 sync s3://kxfleet-dev /saida --only-show-errors
  echo "   $(find "$NUVEM/arquivos" -type f | wc -l) arquivos locais"
  $G storage rsync -r "$(cd "$NUVEM/arquivos" && pwd -W)" "gs://$BUCKET" >/dev/null 2>&1
  echo "   copiados"
}

fase_segredos() {
  say "Segredos no Secret Manager"
  . "$LOCAL/env.sh"
  # Endereço do banco para cada papel (a ponte do Cloud SQL escuta em 127.0.0.1:5432 dentro do serviço).
  db() { printf '%s://%s:%s@%s/kxfleet?sslmode=disable' postgres "$1" "$2" 127.0.0.1:5432; }
  db kxfleet_api "$PG_API_PASSWORD" | put_secret kxfleet-database-url
  db kxfleet_worker "$PG_WORKER_PASSWORD" | put_secret kxfleet-database-url-worker
  # As migrações rodam como o dono das tabelas (kxfleet), como na demonstração local.
  db kxfleet "$PG_OWNER_PASSWORD" | put_secret kxfleet-database-url-migrate
  # Senhas dos papéis: o comando de migração as exige (migração 0006) mesmo quando já aplicada.
  printf '%s' "$PG_API_PASSWORD" | put_secret kxfleet-pg-password-api
  printf '%s' "$PG_WORKER_PASSWORD" | put_secret kxfleet-pg-password-worker
  printf '%s' "$PG_MIGRATE_PASSWORD" | put_secret kxfleet-pg-password-migrate
  python -c "import json,sys; d=json.load(open(sys.argv[1])); m=d.get('metadata',d); sys.stdout.write(m['accessId'])" "$NUVEM/hmac.json" | put_secret kxfleet-s3-access-key
  python -c "import json,sys; d=json.load(open(sys.argv[1])); sys.stdout.write(d['secret'])" "$NUVEM/hmac.json" | put_secret kxfleet-s3-secret-key
  printf '%s' "$SESSION_SECRET" | put_secret kxfleet-session-secret
  printf '%s' "$JWT_PRIVATE_KEY_B64" | put_secret kxfleet-jwt-private-key
  printf '%s' "$FIELD_KEY_K1_B64" | put_secret kxfleet-field-key-k1
  printf '%s' "$RESEND_API_KEY" | put_secret kxfleet-resend-api-key
  printf '%s' "$EXPO_ACCESS_TOKEN" | put_secret kxfleet-expo-access-token
}

fase_imagens() {
  say "Constrói e envia as imagens ($TAG)"
  gcloud auth configure-docker "$REGION-docker.pkg.dev" --quiet >/dev/null 2>&1
  (cd "$ROOT/apps/web" && VITE_API_URL="$PUBLIC_URL" npx vite build --outDir dist-nuvem >/dev/null 2>&1)
  # Só o que o site usa: propostas e documentos soltos na pasta pública não vão para a imagem.
  rm -f "$ROOT"/apps/web/dist-nuvem/*.docx "$ROOT"/apps/web/dist-nuvem/*.pdf "$ROOT"/apps/web/dist-nuvem/_headers
  (cd "$ROOT" && $D build -q -f apps/api/Dockerfile -t "$API_IMAGE" . >/dev/null)
  (cd "$ROOT" && $D build -q -f deploy/gcp/web.Dockerfile --build-arg DIST=apps/web/dist-nuvem -t "$WEB_IMAGE" . >/dev/null)
  $D run --rm "$WEB_IMAGE" caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1 && echo "   Caddyfile válido"
  $D push -q "$API_IMAGE"
  $D push -q "$WEB_IMAGE"
}

fase_servico() {
  say "Publica o serviço $SERVICE em $REGION"
  export SERVICE RUN_SA WEB_IMAGE API_IMAGE PUBLIC_URL BUCKET SQL_CONNECTION
  envsubst '${SERVICE} ${RUN_SA} ${WEB_IMAGE} ${API_IMAGE} ${PUBLIC_URL} ${BUCKET} ${SQL_CONNECTION}' \
    < "$ROOT/deploy/gcp/service.tpl.yaml" > "$NUVEM/service.yaml"
  $G run services replace "$(cd "$NUVEM" && pwd -W)/service.yaml" --region="$REGION"
  # Acesso público: é um site. (A proteção é o login da aplicação.)
  $G run services add-iam-policy-binding "$SERVICE" --region="$REGION" --member=allUsers --role=roles/run.invoker >/dev/null 2>&1 ||
    $G run services update "$SERVICE" --region="$REGION" --no-invoker-iam-check >/dev/null
  $G run services describe "$SERVICE" --region="$REGION" --format='value(status.url)'
  echo "   endereço esperado: $PUBLIC_URL"
}

fase_cicd() {
  say "Liga o GitHub ($GITHUB_REPO) ao Google Cloud, sem chave guardada no GitHub"
  POOL=kxfleet-github
  DEPLOY_SA="kxfleet-deploy@$PROJECT.iam.gserviceaccount.com"
  $G services enable sts.googleapis.com iamcredentials.googleapis.com >/dev/null
  $G iam workload-identity-pools describe "$POOL" --location=global >/dev/null 2>&1 ||
    $G iam workload-identity-pools create "$POOL" --location=global --display-name="GitHub do kxfleet"
  # Só o repositório indicado consegue trocar o token do GitHub por acesso.
  $G iam workload-identity-pools providers describe github --workload-identity-pool="$POOL" --location=global >/dev/null 2>&1 ||
    $G iam workload-identity-pools providers create-oidc github --workload-identity-pool="$POOL" --location=global       --issuer-uri="https://token.actions.githubusercontent.com"       --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository"       --attribute-condition="assertion.repository=='$GITHUB_REPO'"
  $G iam service-accounts describe "$DEPLOY_SA" >/dev/null 2>&1 ||
    $G iam service-accounts create kxfleet-deploy --display-name="Publicação do kxfleet pelo GitHub"
  for role in roles/run.developer roles/cloudsql.client; do
    $G projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$DEPLOY_SA" --role="$role" --condition=None >/dev/null
  done
  $G artifacts repositories add-iam-policy-binding "$REPO" --location="$REGION" --member="serviceAccount:$DEPLOY_SA" --role=roles/artifactregistry.writer >/dev/null
  for name in kxfleet-database-url-migrate kxfleet-pg-password-api kxfleet-pg-password-worker kxfleet-pg-password-migrate; do
    $G secrets add-iam-policy-binding "$name" --member="serviceAccount:$DEPLOY_SA" --role=roles/secretmanager.secretAccessor >/dev/null
  done
  # Publicar exige poder usar a conta do serviço.
  $G iam service-accounts add-iam-policy-binding "$RUN_SA" --member="serviceAccount:$DEPLOY_SA" --role=roles/iam.serviceAccountUser >/dev/null
  $G iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role=roles/iam.workloadIdentityUser     --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository/$GITHUB_REPO" >/dev/null
  PROVIDER="projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/$POOL/providers/github"
  gh variable set GCP_PROJECT -R "$GITHUB_REPO" --body "$PROJECT"
  gh variable set GCP_PROJECT_NUMBER -R "$GITHUB_REPO" --body "$PROJECT_NUMBER"
  gh variable set GCP_REGION -R "$GITHUB_REPO" --body "$REGION"
  gh variable set GCP_SERVICE -R "$GITHUB_REPO" --body "$SERVICE"
  gh variable set GCP_WIF_PROVIDER -R "$GITHUB_REPO" --body "$PROVIDER"
  gh variable set GCP_DEPLOY_SA -R "$GITHUB_REPO" --body "$DEPLOY_SA"
  echo "   pronto: a cada envio, .github/workflows/deploy-gcp.yml publica o serviço"
}

fase_conferir() {
  say "Confere o serviço no ar"
  for path in /healthz /readyz / /v1/bootstrap; do
    printf '   %-14s %s\n' "$path" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$PUBLIC_URL$path")"
  done
}

case "${1:-}" in
  base) fase_base ;;
  banco) fase_banco ;;
  papeis) fase_papeis ;;
  restaurar) fase_restaurar ;;
  bucket) fase_bucket ;;
  arquivos) fase_arquivos ;;
  segredos) fase_segredos ;;
  imagens) fase_imagens ;;
  servico) fase_servico ;;
  conferir) fase_conferir ;;
  cicd) fase_cicd ;;
  *) echo "uso: sh deploy/gcp/publicar.sh <base|banco|papeis|restaurar|bucket|arquivos|segredos|imagens|servico|conferir|cicd>"; exit 2 ;;
esac
