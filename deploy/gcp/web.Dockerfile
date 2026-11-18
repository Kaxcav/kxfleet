# Imagem da porta de entrada: Caddy com o site já construído.
# Contexto: raiz do monorepo, depois de `pnpm --filter web build` com VITE_API_URL
# apontando para o endereço público do serviço.
FROM caddy:2-alpine
# Pasta do site construído (a publicação usa uma pasta própria para não tocar no dist local).
ARG DIST=apps/web/dist
COPY deploy/gcp/Caddyfile /etc/caddy/Caddyfile
COPY ${DIST} /srv
EXPOSE 8080
