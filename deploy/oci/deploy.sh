#!/usr/bin/env bash
# Deploy, update, or roll back Ehtiwa on the VM. Builds the image on the VM (native arm64).
#   bash deploy.sh                 deploy the latest commit of the current branch (git pull)
#   bash deploy.sh <git-ref>       deploy a specific commit/tag
#   bash deploy.sh rollback <tag>  switch back to a previously built image (no rebuild, no migration)
#   bash deploy.sh admin <email>   grant the reviewer role to a registered account
set -euo pipefail
APP_DIR=/opt/ehtiwa/app
cd "$APP_DIR"
COMPOSE=(docker compose --env-file /opt/ehtiwa/compose.env -f deploy/oci/docker-compose.prod.yml)
set_tag() { sed -i "s/^APP_IMAGE_TAG=.*/APP_IMAGE_TAG=$1/" /opt/ehtiwa/compose.env; }

health() {
  local domain; domain=$(grep '^APP_DOMAIN=' /opt/ehtiwa/compose.env | cut -d= -f2)
  for i in $(seq 1 30); do
    if curl -fsS "https://${domain}/api/health" >/dev/null 2>&1; then echo "✓ healthy: https://${domain}"; return 0; fi
    sleep 3
  done
  echo "✗ health check failed — inspect: ${COMPOSE[*]} logs --tail=100 app"; return 1
}

case "${1:-}" in
  rollback)
    TAG="${2:?usage: deploy.sh rollback <tag>   (see /opt/ehtiwa/deploy-history.log)}"
    docker image inspect "ehtiwa-app:$TAG" >/dev/null || { echo "image ehtiwa-app:$TAG not found"; exit 1; }
    set_tag "$TAG"
    "${COMPOSE[@]}" up -d app caddy
    echo "$(date -u +%FT%TZ) rollback $TAG" >> /opt/ehtiwa/deploy-history.log
    health; exit $?
    ;;
  admin)
    EMAIL="${2:?usage: deploy.sh admin <email> [admin|moderator|parent]}"
    "${COMPOSE[@]}" --profile tools run --rm migrate node dist/server/make-admin.mjs "$EMAIL" "${3:-admin}"
    exit $?
    ;;
esac

if [[ -n "${1:-}" ]]; then git fetch --all --tags && git checkout "$1"; else git pull --ff-only; fi
TAG=$(git rev-parse --short HEAD)
set_tag "$TAG"

echo "==> Building ehtiwa-app:$TAG"
"${COMPOSE[@]}" build app
echo "==> Starting database"
"${COMPOSE[@]}" up -d db
echo "==> Migrating (additive, backward-compatible)"
"${COMPOSE[@]}" --profile tools run --rm migrate
echo "==> Starting app + HTTPS proxy"
"${COMPOSE[@]}" up -d app caddy
echo "$(date -u +%FT%TZ) deploy $TAG" >> /opt/ehtiwa/deploy-history.log
health
docker image prune -f --filter "until=720h" >/dev/null || true
