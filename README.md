# FirmaDesk

Free company desk for student teams, clubs, and tiny businesses. Hungarian first, with an English toggle. Phase 1 is accounts, companies, join codes, and people.

The static site lives at the repository root and is meant for GitHub Pages at `https://xxnoelw.github.io/firmadesk/`. The API is a Cloudflare Worker in `firmadesk-api/`.

Money and tasks are not in this phase. Those navigation items stay hidden. Workers cannot see money figures.

## Ask AI to add entries

On the money page (Pénzügyek) the "Kérd meg az AI-t, hogy rögzítse" card turns plain text such as "Kerestünk 300 000 Ft-ot, anyagra elment 100 000" into proposed ledger entries. The user checks them and clicks Hozzáadás. The page then saves them through the normal `POST /transactions`, so the validation and the audit trail are the same as for a manual entry. It only adds entries. For any other question it points to the Advisor.

API: `POST /api/companies/:id/ai/entries` with `{ "content": "..." }` (Owner and Manager only). It returns proposals and saves nothing. Code: `firmadesk-api/src/entry-assist.ts`.

Cost: it uses the same Workers AI binding and model as the Advisor. Text without a number never reaches the model. Each company gets at most 40 model calls a day (`ENTRY_DAY_CAP`), counted apart from the Advisor's messages. Past that cap, when the owner turns AI off, or when the model fails, a free rule-based parser does the job, so the feature keeps working without spending anything.

## Run locally

```bash
cd firmadesk-api
npm ci
cp .dev.vars.example .dev.vars
# Set JOIN_CODE_KEY to the output of: openssl rand -hex 32
npx wrangler d1 migrations apply firmadesk-db --local
npm run dev
```

The local migrate also creates the unused Phase 4 tables in `migrations/0002_ai.sql`. The API does not use them yet. Do not apply that file on the remote database until Phase 4. See `firmadesk-api/DEPLOY.md`.

From the repo root:

```bash
python3 -m http.server 8080
```

Open `http://127.0.0.1:8080/`. On localhost the site calls `http://127.0.0.1:8787`.

## Tests

```bash
node --test test/*.test.js
cd firmadesk-api && npm test
```

`npm test` starts `wrangler dev --local` and runs the API checks against it.

## Deploy

Remote deploy is manual and non-interactive with `CLOUDFLARE_API_TOKEN`. Steps are in `firmadesk-api/DEPLOY.md`.
