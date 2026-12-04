#!/usr/bin/env bash
# Non-interactive deploy. Requires CLOUDFLARE_API_TOKEN and JOIN_CODE_KEY.
# Applies every migrations/*.sql, including 0002_ai.sql. See DEPLOY.md.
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
mig_out=/tmp/firmadesk-deploy/mig.json
mig_err=/tmp/firmadesk-deploy/mig.err
set +e
npx wrangler d1 execute firmadesk-db --remote --json --command "SELECT name FROM d1_migrations ORDER BY id;" >"$mig_out" 2>"$mig_err"
set -e
# The missing-table error is JSON on stdout when --json is set, not stderr.
python3 scripts/read_applied_migrations.py "$mig_out" "$mig_err" > /tmp/firmadesk-deploy/names.txt
mapfile -t applied < /tmp/firmadesk-deploy/names.txt

is_applied() {
  local name="$1"
  local item
  for item in "${applied[@]}"; do
    if [[ "$item" == "$name" ]]; then
      return 0
    fi
  done
  return 1
}

shopt -s nullglob
mapfile -t files < <(printf '%s\n' migrations/*.sql | sort)
for file in "${files[@]}"; do
  base="$(basename "$file")"
  if is_applied "$base"; then
    echo "$base is already recorded in d1_migrations."
    continue
  fi
  echo "Applying $base..."
  npx wrangler d1 execute firmadesk-db --remote --yes --file="./$file"
  npx wrangler d1 execute firmadesk-db --remote --yes --command \
    "CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL); INSERT OR IGNORE INTO d1_migrations (name) VALUES ('${base//\'/\'\'}');"
done

echo "Uploading JOIN_CODE_KEY (value is not printed)..."
printf '%s' "$JOIN_CODE_KEY" | npx wrangler secret put JOIN_CODE_KEY

echo "Deploying firmadesk-api..."
npx wrangler deploy

cat <<'EOF'

Deploy finished.
If the printed workers.dev host is not
  https://firmadesk-api.knoel99-morcik.workers.dev
change the single PROD_API constant in js/auth.js and redeploy the static site.
0002_ai.sql is applied with the other migration files when it is not yet in d1_migrations.
The Worker expects an AI binding. The API token needs Workers AI permission on this account.
Do not set AI_MOCK on the production Worker.
GitHub Pages: Settings → Pages → Deploy from branch → main → / (root).
Site: https://xxnoelw.github.io/firmadesk/
EOF
