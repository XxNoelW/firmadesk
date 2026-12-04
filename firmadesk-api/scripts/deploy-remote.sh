#!/usr/bin/env bash
# Non-interactive Phase 1 deploy. Requires CLOUDFLARE_API_TOKEN and JOIN_CODE_KEY.
# Does not apply migrations/0002_ai.sql. See DEPLOY.md.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ -z "${CLOUDFLARE_API_TOKEN:-}" ]]; then
  echo "Set CLOUDFLARE_API_TOKEN to a token that can edit Workers and D1 on account 46f626d52e6a1fa511c2cfa40cc2b602." >&2
  exit 1
fi
if [[ ! "${JOIN_CODE_KEY:-}" =~ ^[0-9a-fA-F]{64}$ ]]; then
  echo "Set JOIN_CODE_KEY to 64 hex characters (openssl rand -hex 32). Do not commit it." >&2
  exit 1
fi

export D1_LOCATION="${D1_LOCATION:-weur}"
PLACEHOLDER="00000000-0000-0000-0000-000000000000"

if grep -q "$PLACEHOLDER" wrangler.jsonc; then
  echo "Creating D1 database firmadesk-db (location hint: ${D1_LOCATION})..."
  npx wrangler d1 create firmadesk-db --location "$D1_LOCATION" --binding DB
fi

if grep -q "$PLACEHOLDER" wrangler.jsonc; then
  echo "wrangler.jsonc still has the placeholder database_id. Paste the real id, then re-run." >&2
  exit 1
fi

mkdir -p /tmp/firmadesk-deploy
set +e
npx wrangler d1 execute firmadesk-db --remote --json --command "SELECT name FROM d1_migrations WHERE name = '0001_init.sql';" \
  >/tmp/firmadesk-deploy/mig.json 2>/tmp/firmadesk-deploy/mig.err
mig_status=$?
set -e

applied="no"
if [[ "$mig_status" -eq 0 ]]; then
  applied="$(python3 - <<'PY'
import json
raw = open("/tmp/firmadesk-deploy/mig.json", encoding="utf-8").read()
start = raw.find("[")
if start < 0:
    start = raw.find("{")
data = json.loads(raw[start:])
rows = data if isinstance(data, list) else [data]
found = False
for item in rows:
    for row in item.get("results") or []:
        if row.get("name") == "0001_init.sql":
            found = True
print("yes" if found else "no")
PY
)"
else
  if ! grep -qi "no such table" /tmp/firmadesk-deploy/mig.err; then
    echo "Could not read d1_migrations:" >&2
    cat /tmp/firmadesk-deploy/mig.err >&2
    exit 1
  fi
fi

if [[ "$applied" != "yes" ]]; then
  echo "Applying migrations/0001_init.sql only (Phase 4 file 0002_ai.sql stays unapplied)..."
  npx wrangler d1 execute firmadesk-db --remote --yes --file=./migrations/0001_init.sql
  npx wrangler d1 execute firmadesk-db --remote --yes --command \
    "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL); INSERT INTO d1_migrations (name) VALUES ('0001_init.sql');"
else
  echo "0001_init.sql is already recorded in d1_migrations."
fi

echo "Uploading JOIN_CODE_KEY (value is not printed)..."
printf '%s' "$JOIN_CODE_KEY" | npx wrangler secret put JOIN_CODE_KEY

echo "Deploying firmadesk-api..."
npx wrangler deploy

cat <<'EOF'

Phase 1 deploy finished.
If the printed workers.dev host is not
  https://firmadesk-api.knoel99-morcik.workers.dev
change the single PROD_API constant in js/auth.js and redeploy the static site.
Do not run `npm run migrate:remote` until Phase 4: that command also applies migrations/0002_ai.sql.
GitHub Pages: Settings → Pages → Deploy from branch → main → / (root).
Site: https://xxnoelw.github.io/firmadesk/
EOF
