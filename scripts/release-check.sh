#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "== Huishouden releasecheck =="
echo "1/6 lint"
npm run lint
echo "2/6 typecheck"
npm run typecheck
echo "3/6 tests"
npm test
echo "4/6 build"
npm run build
echo "5/6 database migrations"
npm run db:migrate
echo "6/6 productie-deploy- en rollbackguards"
if bash scripts/deploy-remote.sh >/tmp/huishouden-deploy-guard.log 2>&1; then
  echo "Deploy guard faalde: deploy zonder bevestiging mocht niet slagen." >&2
  exit 1
fi
if bash scripts/rollback-remote.sh >/tmp/huishouden-rollback-guard.log 2>&1; then
  echo "Rollback guard faalde: rollback zonder bevestiging mocht niet slagen." >&2
  exit 1
fi
if ! rg -q "Productie-rollback niet gestart" /tmp/huishouden-rollback-guard.log; then
  cat /tmp/huishouden-rollback-guard.log >&2
  echo "Rollback guard gaf niet de verwachte blokkademelding." >&2
  exit 1
fi
if ! rg -q "Productie-deploy niet gestart" /tmp/huishouden-deploy-guard.log; then
  cat /tmp/huishouden-deploy-guard.log >&2
  echo "Deploy guard gaf niet de verwachte blokkademelding." >&2
  exit 1
fi
for required in \
  "pg_dump -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Fc" \
  'pre-deploy-${COMMIT}-' \
  'pg_dump faalde; deploy gestopt' \
  'Database-back-up is leeg; deploy gestopt' \
  "name 'pre-deploy-*.dump'"; do
  if ! grep -qF -- "${required}" scripts/deploy.sh; then
    echo "Deploy-back-upguard faalde: scripts/deploy.sh mist '${required}'." >&2
    exit 1
  fi
done
backup_line="$(grep -n 'pg_dump -U' scripts/deploy.sh | head -n1 | cut -d: -f1)"
migrate_line="$(grep -n 'npm run db:migrate' scripts/deploy.sh | head -n1 | cut -d: -f1)"
if [[ -z "${backup_line}" || -z "${migrate_line}" || "${backup_line}" -ge "${migrate_line}" ]]; then
  echo "Deploy-back-upguard faalde: de database-back-up moet vóór de migraties staan." >&2
  exit 1
fi
if ! grep -qF "pg_restore" scripts/rollback-remote.sh; then
  echo "Rollbackguard faalde: rollback-remote.sh vermeldt niet hoe de dump terug te zetten is." >&2
  exit 1
fi
echo "Releasecheck klaar. Productie is niet gedeployed."
