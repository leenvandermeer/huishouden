#!/usr/bin/env bash

set -euo pipefail

log() {
  echo "$*"
}

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${REPO_DIR}/infra/.env.prod"
COMPOSE_FILE="${REPO_DIR}/docker-compose.yml"

if [[ "${CONFIRM_PRODUCTION_DEPLOY:-}" != "ja" ]]; then
  echo "❌  Productie-deploy niet gestart."
  echo "   Draai productie alleen bewust, bijvoorbeeld via:"
  echo "   bash scripts/deploy-remote.sh --confirm-production"
  exit 1
fi

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "❌  ${ENV_FILE} niet gevonden."
  echo "   Kopieer infra/.env.prod.example naar infra/.env.prod en vul de productiegegevens in."
  exit 1
fi

# shellcheck disable=SC1090
source "${ENV_FILE}"

APP_HOST_PORT="${APP_HOST_PORT:-3000}"
PUBLIC_URL="${APP_URL:-http://localhost:${APP_HOST_PORT}}"
PUBLIC_HOST=""
if [[ "${PUBLIC_URL}" =~ ^https?://([^/:]+) ]]; then
  PUBLIC_HOST="${BASH_REMATCH[1]}"
fi

echo ""
echo "══════════════════════════════════════════════════"
echo "  Huishouden — Deploy"
echo "  $(date '+%Y-%m-%d %H:%M:%S')"
echo "══════════════════════════════════════════════════"
echo ""

cd "${REPO_DIR}"

log "▶  1/6  Git-versie controleren..."
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Git checkout ontbreekt; gebruik scripts/deploy-remote.sh." >&2
  exit 1
fi
if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  echo "Commit eerst de gewijzigde broncode." >&2
  exit 1
fi
COMMIT="$(git rev-parse --short HEAD)"
log "   Commit: ${COMMIT}"
echo ""

log "▶  2/6  Database starten..."
docker compose \
  --env-file "${ENV_FILE}" \
  -f "${COMPOSE_FILE}" \
  up -d postgres
echo ""

log "▶  3/6  Database-back-up maken..."
BACKUP_DIR="${REPO_DIR}/backups"
BACKUP_KEEP="${DEPLOY_BACKUP_KEEP:-10}"
BACKUP_FILE="${BACKUP_DIR}/pre-deploy-${COMMIT}-$(date -u '+%Y%m%dT%H%M%SZ').dump"
mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
  if docker exec huishouden-postgres sh -c 'pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB"' >/dev/null 2>&1; then
    break
  fi
  if [[ "${attempt}" == "12" ]]; then
    echo "❌  Database niet bereikbaar voor de back-up; deploy gestopt." >&2
    exit 1
  fi
  sleep 5
done
if ! (umask 077 && docker exec huishouden-postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "${BACKUP_FILE}"); then
  rm -f "${BACKUP_FILE}"
  echo "❌  pg_dump faalde; deploy gestopt vóór de migraties." >&2
  exit 1
fi
if [[ ! -s "${BACKUP_FILE}" ]]; then
  rm -f "${BACKUP_FILE}"
  echo "❌  Database-back-up is leeg; deploy gestopt vóór de migraties." >&2
  exit 1
fi
# Keep only the most recent deploy dumps (sorted on the UTC timestamp, not the
# commit hash); manual backups use other names and are never touched.
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'pre-deploy-*.dump' -print \
  | awk -F- '{ print $NF "\t" $0 }' \
  | sort -r \
  | cut -f2- \
  | tail -n "+$((BACKUP_KEEP + 1))" \
  | while IFS= read -r old_backup; do rm -f "${old_backup}"; done
log "   Back-up: ${BACKUP_FILE} ($(du -h "${BACKUP_FILE}" | cut -f1))"
log "   Terugzetten: docker exec -i huishouden-postgres sh -c 'pg_restore -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" --clean --if-exists --no-owner --single-transaction' < ${BACKUP_FILE}"
echo ""

log "▶  4/6  Database migraties uitvoeren..."
docker compose \
  --env-file "${ENV_FILE}" \
  -f "${COMPOSE_FILE}" \
  --profile operations \
  build operations

docker compose \
  --env-file "${ENV_FILE}" \
  -f "${COMPOSE_FILE}" \
  --profile operations \
  run --rm operations npm run db:migrate

if [[ -n "${SEED_ADMIN_EMAIL:-}" && -n "${SEED_ADMIN_PASSWORD:-}" ]]; then
  docker compose \
    --env-file "${ENV_FILE}" \
    -f "${COMPOSE_FILE}" \
    --profile operations \
    run --rm operations npm run db:seed
fi
echo ""

log "▶  5/6  Applicatie bouwen en herstarten..."
docker compose \
  --env-file "${ENV_FILE}" \
  -f "${COMPOSE_FILE}" \
  --profile app \
  up -d --build app
echo ""

log "▶  6/6  Health checks..."
sleep 5

LOCAL_STATUS="$(curl -s -o /dev/null -w "%{http_code}" --max-time 10 "http://localhost:${APP_HOST_PORT}/api/health" 2>/dev/null || echo "000")"
if [[ "${LOCAL_STATUS}" == "200" ]]; then
  log "   ✅  Lokale healthcheck ok (HTTP ${LOCAL_STATUS})"
else
  log "   ⚠️   Lokale healthcheck gaf HTTP ${LOCAL_STATUS}"
fi

PUBLIC_STATUS="$(curl -s -o /dev/null -w "%{http_code}" --max-time 15 "${PUBLIC_URL}/api/health" 2>/dev/null || echo "000")"
if [[ "${PUBLIC_STATUS}" == "200" ]]; then
  log "   ✅  Publieke healthcheck ok op ${PUBLIC_URL} (HTTP ${PUBLIC_STATUS})"
else
  log "   ⚠️   Publieke healthcheck gaf HTTP ${PUBLIC_STATUS} op ${PUBLIC_URL}"
  if [[ -n "${PUBLIC_HOST}" ]] && ! getent hosts "${PUBLIC_HOST}" >/dev/null 2>&1; then
    log "      DNS mist nog voor ${PUBLIC_HOST}."
    log "      Zet een A-record naar het server-IP, en optioneel een AAAA-record als IPv6 gebruikt wordt."
  fi
fi

echo ""
echo "══════════════════════════════════════════════════"
echo "  Deploy klaar — commit ${COMMIT}"
echo "  Database-back-up: ${BACKUP_FILE}"
echo "══════════════════════════════════════════════════"
echo ""
