#!/bin/sh
# Cria (ou remove) a verificação de disponibilidade em /readyz e a política de alerta por e-mail
# no Google Cloud Monitoring para o serviço publicado no Cloud Run.
#
# Uso (Git Bash, na raiz do repositório):
#   sh deploy/gcp/alerta-queda.sh <email-de-alerta>
#   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/alerta-queda.sh <email-de-alerta>
#   PROJECT=gemini-enterprise-pre-venda sh deploy/gcp/alerta-queda.sh desfazer <email-de-alerta>
#
# O endereço de e-mail é sempre recebido por parâmetro e nunca fica gravado em arquivo do repositório.
set -eu

PROJECT="${PROJECT:-kxfleet}"
REGION="${REGION:-southamerica-east1}"
SERVICE="${SERVICE:-hyperfleet}"
CHECK_PATH="${CHECK_PATH:-/readyz}"
UPTIME_DISPLAY_NAME="${UPTIME_DISPLAY_NAME:-hyperfleet-readyz}"
POLICY_DISPLAY_NAME="${POLICY_DISPLAY_NAME:-hyperfleet-queda}"

G="gcloud --project=$PROJECT"

say() { printf '\n== %s\n' "$*"; }

usage() {
  echo "uso:" >&2
  echo "  sh deploy/gcp/alerta-queda.sh <email>" >&2
  echo "  sh deploy/gcp/alerta-queda.sh desfazer [email]" >&2
  exit 2
}

ACTION="criar"
if [ "${1:-}" = "desfazer" ] || [ "${1:-}" = "remover" ]; then
  ACTION="desfazer"
  shift
fi

ALERT_EMAIL="${1:-}"
if [ "$ACTION" = "criar" ]; then
  case "$ALERT_EMAIL" in
    *@*.*) ;;
    *)
      echo "Erro: informe um endereço de e-mail válido como parâmetro." >&2
      usage
      ;;
  esac
fi

if [ "$ACTION" = "desfazer" ]; then
  say "Removendo política de alerta e verificação de disponibilidade em $PROJECT"
  for pol in $($G alpha monitoring policies list --filter="displayName=\"$POLICY_DISPLAY_NAME\"" --format="value(name)" 2>/dev/null | tr -d '\r'); do
    $G alpha monitoring policies delete "$pol" --quiet
    echo "   política removida: $pol"
  done
  for chk in $($G monitoring uptime list-configs --filter="displayName=\"$UPTIME_DISPLAY_NAME\"" --format="value(name)" 2>/dev/null | tr -d '\r'); do
    $G monitoring uptime delete "$chk" --quiet
    echo "   verificação removida: $chk"
  done
  if [ -n "$ALERT_EMAIL" ]; then
    for ch in $($G beta monitoring channels list --filter="type=\"email\" AND labels.email_address=\"$ALERT_EMAIL\"" --format="value(name)" 2>/dev/null | tr -d '\r'); do
      $G beta monitoring channels delete "$ch" --quiet
      echo "   canal de e-mail removido: $ch"
    done
  fi
  echo "   pronto"
  exit 0
fi

PROJECT_NUMBER="$($G projects describe "$PROJECT" --format='value(projectNumber)' | tr -d '\r')"
SERVICE_URL="$($G run services describe "$SERVICE" --region="$REGION" --format='value(status.url)' 2>/dev/null | tr -d '\r' || true)"
PUBLIC_URL="${PUBLIC_URL:-${SERVICE_URL:-https://$SERVICE-$PROJECT_NUMBER.$REGION.run.app}}"
PUBLIC_HOST="$(printf '%s' "$PUBLIC_URL" | sed -e 's|^https://||' -e 's|^http://||' -e 's|/.*$||')"

say "Resumo da verificação de disponibilidade"
printf '   Projeto:     %s (%s)\n' "$PROJECT" "$PROJECT_NUMBER"
printf '   Serviço:     %s (%s)\n' "$SERVICE" "$REGION"
printf '   Endereço:    https://%s%s\n' "$PUBLIC_HOST" "$CHECK_PATH"
printf '   Notificação: %s\n' "$ALERT_EMAIL"

HTTP_CODE="$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "https://$PUBLIC_HOST$CHECK_PATH" || true)"
printf '   Resposta atual de %s: HTTP %s\n' "$CHECK_PATH" "${HTTP_CODE:-sem resposta}"
if [ "$HTTP_CODE" != "200" ]; then
  echo "Atenção: https://$PUBLIC_HOST$CHECK_PATH respondeu HTTP ${HTTP_CODE:-000} (esperado: 200)." >&2
  echo "/readyz responde 200 só quando banco, migrações, Redis e consumidor de eventos estão bem: confira o serviço antes de criar o alerta." >&2
  echo "Não use /healthz no Cloud Run: o próprio Google responde 404 nesse caminho e o pedido não chega ao serviço." >&2
fi

printf '\nA verificação de disponibilidade executa chamadas periódicas ao Cloud Run (dentro da franquia gratuita do Cloud Monitoring, mas consome requisições do serviço).\n'
printf 'Deseja criar a verificação e a política de alerta agora? [s/N]: '
read -r CONFIRM
case "$CONFIRM" in
  s|S|sim|SIM) ;;
  *)
    echo "Operação cancelada pelo operador. Nenhum recurso foi criado."
    exit 1
    ;;
esac

say "Ativando a API do Cloud Monitoring"
$G services enable monitoring.googleapis.com --quiet

say "Criando ou reaproveitando o canal de notificação por e-mail"
CHANNEL_ID="$($G beta monitoring channels list \
  --filter="type=\"email\" AND labels.email_address=\"$ALERT_EMAIL\"" \
  --format="value(name)" | head -n 1 | tr -d '\r')"
if [ -z "$CHANNEL_ID" ]; then
  CHANNEL_ID="$($G beta monitoring channels create \
    --display-name="Alerta HyperFleet" \
    --type=email \
    --channel-labels="email_address=$ALERT_EMAIL" \
    --format="value(name)" | tr -d '\r')"
fi
echo "   canal: $CHANNEL_ID"

say "Criando ou reaproveitando a verificação de disponibilidade ($UPTIME_DISPLAY_NAME)"
UPTIME_ID="$($G monitoring uptime list-configs \
  --filter="displayName=\"$UPTIME_DISPLAY_NAME\"" \
  --format="value(name)" | head -n 1 | tr -d '\r')"
if [ -z "$UPTIME_ID" ]; then
  UPTIME_ID="$($G monitoring uptime create "$UPTIME_DISPLAY_NAME" \
    --resource-type=uptime-url \
    --resource-labels="host=$PUBLIC_HOST,project_id=$PROJECT" \
    --protocol=https \
    --path="$CHECK_PATH" \
    --period=1 \
    --timeout=10 \
    --status-classes=2xx \
    --format="value(name)" | tr -d '\r')"
fi
UPTIME_KEY="${UPTIME_ID##*/}"
echo "   verificação: $UPTIME_ID (chave: $UPTIME_KEY)"

say "Criando ou reaproveitando a política de alerta ($POLICY_DISPLAY_NAME)"
EXISTING_POLICY="$($G alpha monitoring policies list \
  --filter="displayName=\"$POLICY_DISPLAY_NAME\"" \
  --format="value(name)" | head -n 1 | tr -d '\r')"

if [ -n "$EXISTING_POLICY" ]; then
  echo "   política já existente: $EXISTING_POLICY"
else
  TMP_POLICY="$(mktemp)"
  trap 'rm -f "$TMP_POLICY"' EXIT INT TERM
  cat > "$TMP_POLICY" <<EOF
{
  "displayName": "$POLICY_DISPLAY_NAME",
  "combiner": "OR",
  "enabled": true,
  "notificationChannels": [
    "$CHANNEL_ID"
  ],
  " documentation": {
    "content": "O serviço $SERVICE ($PUBLIC_HOST$CHECK_PATH) parou de responder 200 na verificação de disponibilidade. Consulte docs/runbooks/alerta-queda.md.",
    "mimeType": "text/markdown"
  },
  "conditions": [
    {
      "displayName": "Falha na verificação de disponibilidade ($UPTIME_DISPLAY_NAME)",
      "conditionThreshold": {
        "filter": "resource.type=\"uptime_url\" AND metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND metric.label.\"check_id\"=\"$UPTIME_KEY\"",
        "comparison": "COMPARISON_GT",
        "thresholdValue": 1,
        "duration": "120s",
        "aggregations": [
          {
            "alignmentPeriod": "60s",
            "perSeriesAligner": "ALIGN_NEXT_OLDER",
            "crossSeriesReducer": "REDUCE_COUNT_FALSE",
            "groupByFields": [
              "resource.label.project_id",
              "resource.label.host"
            ]
          }
        ]
      }
    }
  ]
}
EOF
  sed -i 's/" documentation"/"documentation"/' "$TMP_POLICY"
  POLICY_ID="$($G alpha monitoring policies create --policy-from-file="$TMP_POLICY" --format="value(name)" | tr -d '\r')"
  rm -f "$TMP_POLICY"
  echo "   política criada: $POLICY_ID"
fi

say "Concluído"
echo "   Para remover depois: PROJECT=$PROJECT sh deploy/gcp/alerta-queda.sh desfazer $ALERT_EMAIL"
