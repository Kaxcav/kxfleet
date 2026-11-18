# kxfleet api — imagem para Railway (Parte 8.1)
# Build context: raiz do monorepo (railway.json aponta dockerfilePath para cá).
FROM golang:1.27-alpine AS build
WORKDIR /src
COPY apps/api/go.mod apps/api/go.sum ./apps/api/
RUN cd apps/api && go mod download
COPY apps/api/ ./apps/api/
RUN cd apps/api && CGO_ENABLED=0 go build -o /bin/api ./cmd/api

FROM alpine:3.21
RUN apk add --no-cache postgresql-client tzdata ca-certificates && adduser -D -u 10001 kxfleet
USER kxfleet
EXPOSE 8080
COPY --from=build /bin/api /bin/api
ENTRYPOINT ["/bin/api"]
