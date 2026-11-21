#!/bin/sh
# Ensaio de restauração do backup do Cloud SQL do HyperFleet.
#
# Cria uma instância temporária de teste a partir do backup automático mais recente (ou por clone
# direto da instância principal), confere pela ponte do Cloud SQL que as tabelas principais
# (tenants, checklists e service_orders) têm linhas, mostra a contagem na tela e apaga a instância
# temporária ao terminar.
#
# Uso (Git Bash, na raiz do repositório):
#   sh deploy/gcp/ensaio-restauracao.sh
#   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/ensaio-restauracao.sh
#   MODE=clone PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/ensaio-restauracao.sh
#
# Nenhum segredo é escrito neste arquivo nem impresso na tela: a URL administrativa é lida do
# Secret Manager (kxfleet-database-url-migrate) em memória apenas para abrir a consulta de leitura.
set -eu

# No Git Bash, caminhos e variáveis passados ao Docker não podem sofrer conversão do MSYS;
# o gcloud, ao contrário, precisa do ambiente normal.
D="env MSYS_NO_PATHCONV=1 docker"

PROJECT="${PROJECT:-kxfleet}"
REGION="${REGION:-southamerica-east1}"
SERVICE="${SERVICE:-hyperfleet}"
SQL_INSTANCE="${SQL_INSTANCE:-kxfleet-pg}"
SQL_TIER="${SQL_TIER:-db-g1-small}"
MODE="${MODE:-backup}"
STAMP="$(date -u +%Y%m%d%H%M%S)"
DRILL_INSTANCE="${DRILL_INSTANCE:-${SQL_INSTANCE}-ensaio-${STAMP}}"
if [ "$DRILL_INSTANCE" = "$SQL_INSTANCE" ]; then echo "DRILL_INSTANCE não pode ser a instância de produção ($SQL_INSTANCE)." >&2; exit 1; fi
PROXY_CONTAINER="kxensaio-sql-${STAMP}"
DOCKER_NET="kxnuvem"

G="gcloud --project=$PROJECT"

say() { printf '\n== %s\n' "$*"; }

say "Conferindo a instância principal ($SQL_INSTANCE no projeto $PROJECT)"
STATE="$($G sql instances describe "$SQL_INSTANCE" --format='value(state)' | tr -d '\r')"
if [ "$STATE" != "RUNNABLE" ]; then
  echo "Erro: a instância $SQL_INSTANCE está no estado '$STATE' (esperado: RUNNABLE)." >&2
  exit 1
fi

BACKUP_LINE="$($G sql backups list --instance="$SQL_INSTANCE" \
  --filter="status=SUCCESSFUL" \
  --sort-by="~windowStartTime" \
  --limit=1 \
  --format="value(id,windowStartTime)" | tr -d '\r')"
BACKUP_ID="$(printf '%s' "$BACKUP_LINE" | awk '{print $1}')"
BACKUP_TIME="$(printf '%s' "$BACKUP_LINE" | awk '{print $2}')"

if [ -z "$BACKUP_ID" ]; then
  echo "Erro: nenhum backup concluído (SUCCESSFUL) foi encontrado para a instância $SQL_INSTANCE." >&2
  exit 1
fi

printf '   Projeto:             %s\n' "$PROJECT"
printf '   Região:              %s\n' "$REGION"
printf '   Instância de origem: %s\n' "$SQL_INSTANCE"
printf '   Backup mais recente: %s (iniciado em %s)\n' "$BACKUP_ID" "$BACKUP_TIME"
printf '   Instância de teste:  %s (%s, modo: %s)\n' "$DRILL_INSTANCE" "$SQL_TIER" "$MODE"

printf '\nA instância %s gera cobrança por hora no Cloud SQL enquanto existir e será apagada ao final.\n' "$DRILL_INSTANCE"
printf 'Deseja criar a instância de teste e iniciar o ensaio agora? [s/N]: '
read -r CONFIRM
case "$CONFIRM" in
  s|S|sim|SIM) ;;
  *)
    echo "Ensaio cancelado pelo operador. Nenhum recurso foi criado."
    exit 1
    ;;
esac

CREATED_INSTANCE=0

cleanup() {
  $D rm -f "$PROXY_CONTAINER" >/dev/null 2>&1 || true
  if [ "$CREATED_INSTANCE" -eq 1 ]; then
    say "Apagando a instância temporária $DRILL_INSTANCE"
    $G sql instances delete "$DRILL_INSTANCE" --quiet >/dev/null 2>&1 ||
      echo "Atenção: não foi possível apagar $DRILL_INSTANCE automaticamente. Rode: gcloud sql instances delete $DRILL_INSTANCE --project=$PROJECT" >&2
  fi
}
trap cleanup EXIT INT TERM

if [ "$MODE" = "clone" ]; then
  say "Clonando $SQL_INSTANCE para $DRILL_INSTANCE (leva de 5 a 10 minutos)"
  CREATED_INSTANCE=1
  $G sql instances clone "$SQL_INSTANCE" "$DRILL_INSTANCE" --quiet
else
  say "Criando a instância temporária $DRILL_INSTANCE ($SQL_TIER) e restaurando o backup $BACKUP_ID (leva de 8 a 15 minutos)"
  CREATED_INSTANCE=1
  $G sql instances create "$DRILL_INSTANCE" \
    --database-version=POSTGRES_17 \
    --edition=enterprise \
    --tier="$SQL_TIER" \
    --region="$REGION" \
    --availability-type=zonal \
    --storage-type=SSD \
    --storage-size=20GB \
    --storage-auto-increase \
    --no-backup \
    --quiet
  $G sql backups restore "$BACKUP_ID" \
    --restore-instance="$DRILL_INSTANCE" \
    --backup-instance="$SQL_INSTANCE" \
    --quiet
fi

say "Abrindo ponte local para a instância de teste ($PROJECT:$REGION:$DRILL_INSTANCE)"
MIGRATE_URL="$($G secrets versions access latest --secret=kxfleet-database-url-migrate | tr -d '\r')"
if [ -z "$MIGRATE_URL" ]; then
  echo "Erro: segredo kxfleet-database-url-migrate vazio ou inacessível." >&2
  exit 1
fi
DRILL_DB_URL="$(printf '%s' "$MIGRATE_URL" | sed "s/@127\.0\.0\.1:5432/@$PROXY_CONTAINER:5432/")"

$D network inspect "$DOCKER_NET" >/dev/null 2>&1 || $D network create "$DOCKER_NET" >/dev/null
$D rm -f "$PROXY_CONTAINER" >/dev/null 2>&1 || true
$D run -d --name "$PROXY_CONTAINER" --network "$DOCKER_NET" \
  gcr.io/cloud-sql-connectors/cloud-sql-proxy:latest \
  --address=0.0.0.0 --port=5432 \
  --token="$(gcloud auth print-access-token --quiet | tr -d '\r')" \
  "$PROJECT:$REGION:$DRILL_INSTANCE" >/dev/null
sleep 6

say "Conferindo contagens nas tabelas principais (tenants, checklists, service_orders)"
COUNTS="$($D run --rm -i --network "$DOCKER_NET" -e DRILL_DB_URL="$DRILL_DB_URL" postgres:17 \
  sh -c 'psql "$DRILL_DB_URL" -v ON_ERROR_STOP=1 -At <<\SQL
select '\''tenants'\'', count(*) from tenants;
select '\''checklists'\'', count(*) from checklists;
select '\''service_orders'\'', count(*) from service_orders;
select '\''goose_db_version'\'', coalesce(max(version_id), 0) from goose_db_version where is_applied;
SQL' | tr -d '\r')"

printf '%s\n' "$COUNTS" | awk -F'|' '{printf "   %-18s %s\n", $1":", $2}'

TENANTS_COUNT="$(printf '%s\n' "$COUNTS" | awk -F'|' '$1=="tenants"{print $2}')"
CHECKLISTS_COUNT="$(printf '%s\n' "$COUNTS" | awk -F'|' '$1=="checklists"{print $2}')"
ORDERS_COUNT="$(printf '%s\n' "$COUNTS" | awk -F'|' '$1=="service_orders"{print $2}')"

if [ "${TENANTS_COUNT:-0}" -le 0 ] || [ "${CHECKLISTS_COUNT:-0}" -le 0 ] || [ "${ORDERS_COUNT:-0}" -le 0 ]; then
  echo "Erro: uma ou mais tabelas principais voltaram vazias (tenants=$TENANTS_COUNT, checklists=$CHECKLISTS_COUNT, service_orders=$ORDERS_COUNT)." >&2
  exit 1
fi

say "Apagando a instância de teste $DRILL_INSTANCE"
$D rm -f "$PROXY_CONTAINER" >/dev/null 2>&1 || true
$G sql instances delete "$DRILL_INSTANCE" --quiet
CREATED_INSTANCE=0

say "Ensaio concluído com sucesso"
printf '   Backup verificado: %s (%s)\n' "$BACKUP_ID" "$BACKUP_TIME"
printf '   Instância %s removida.\n' "$DRILL_INSTANCE"
