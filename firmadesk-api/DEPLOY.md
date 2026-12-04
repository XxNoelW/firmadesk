# Deploy FirmaDesk

Phase 1 ships the static site on GitHub Pages and the API as a new Cloudflare Worker. This repo does not deploy itself. Do not reuse the SubStop Worker or `substop-db`.

Account: `46f626d52e6a1fa511c2cfa40cc2b602` (same account as SubStop).
Worker name: `firmadesk-api`.
D1 database name: `firmadesk-db`.
`wrangler.jsonc` keeps `database_id` `00000000-0000-0000-0000-000000000000` until the first remote create replaces it.

The commands below are non-interactive when `CLOUDFLARE_API_TOKEN` is set. Wrangler reads that variable; do not put the token in a file in this repo.

## 1. Token and key

Export a Cloudflare API token that can create a D1 database and deploy a Worker on the account above.

```bash
export CLOUDFLARE_API_TOKEN="paste-the-token-here"
export JOIN_CODE_KEY="$(openssl rand -hex 32)"
```

`JOIN_CODE_KEY` must be 64 hex characters (32 bytes). It encrypts the current join code so the Owner and Managers can show it again. It is not a password and it must not be committed.

## 2. One command

From `firmadesk-api/`:

```bash
npm ci
bash scripts/deploy-remote.sh
```

What the script does, in order:

1. If `wrangler.jsonc` still has the zero UUID, run
   `npx wrangler d1 create firmadesk-db --location "${D1_LOCATION:-weur}" --binding DB`.
   `--binding DB` updates the existing `DB` binding in `wrangler.jsonc` (including `migrations_dir`) and does not open a prompt. The default location hint is Western Europe (`weur`). Set `D1_LOCATION` to `eeur`, `apac`, `oc`, `wnam`, or `enam` before the script if you want a different hint.
2. Read `d1_migrations`. A missing table is reported as JSON on **stdout** (`no such table: d1_migrations`), which the script treats as “nothing applied”. It then applies every `migrations/*.sql` that is not already recorded, **except** `0002_ai.sql`, and records each name in `d1_migrations`. Phases 2 and 3 do not add a migration file.
3. Upload the key without putting it on the command line:
   `printf '%s' "$JOIN_CODE_KEY" | npx wrangler secret put JOIN_CODE_KEY`.
   When stdin is not a terminal, Wrangler reads the secret from the pipe.
4. `npx wrangler deploy`.

Do **not** run `npm run migrate:remote` or `npx wrangler d1 migrations apply firmadesk-db --remote` in Phase 1. Those commands apply every file in `migrations/`, including `migrations/0002_ai.sql`. That file stays in the repo for Phase 4 and must not be applied yet.

If `firmadesk-db` already exists and the config still has the zero UUID, `d1 create` fails. Run `npx wrangler d1 list`, put that database's id in `wrangler.jsonc` in place of the zeros, and run the script again.

## 3. API origin in the static site

`js/auth.js` has one production constant:

```js
var PROD_API = "https://firmadesk-api.knoel99-morcik.workers.dev";
```

If `wrangler deploy` prints a different `workers.dev` host, change that one line to the printed origin (scheme + host, no path) and push the static site again. Localhost and `127.0.0.1` always call `http://127.0.0.1:8787` and ignore `PROD_API`.

## 4. GitHub Pages

In the GitHub repo settings: Pages → Deploy from branch → `main` → `/ (root)`.

The site is `https://xxnoelw.github.io/firmadesk/`. There is no root `CNAME`. CORS already allows `https://xxnoelw.github.io`.

## 5. Phase 4, later

When the AI advisor is ready:

```bash
npx wrangler d1 migrations apply firmadesk-db --remote --force
```

`--force` skips the confirmation. Because step 2 recorded `0001_init.sql`, this applies `0002_ai.sql` only.

## Local check

```bash
cd firmadesk-api
npm ci
cp .dev.vars.example .dev.vars
# put JOIN_CODE_KEY=<64 hex chars> in .dev.vars
npx wrangler d1 migrations apply firmadesk-db --local
npm run dev
```

`migrations apply --local` also creates the unused Phase 4 tables, because `0002_ai.sql` is in `migrations/`. The API does not read them until Phase 4. The remote script skips that file.

From the repo root, in another terminal:

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080/`. The page calls `http://127.0.0.1:8787`.

To check the GitHub Pages subpath, serve the parent directory so the site is under `/firmadesk/`. Relative asset URLs and `404.html` both use that prefix.
