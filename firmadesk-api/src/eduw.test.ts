import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { handle } from "./routes.ts";
import { HttpError } from "./http.ts";

// Small D1 stand-in on top of node:sqlite, with every migration applied.
function makeDb() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), "utf8"));
  const stmt = (sql: string, args: unknown[] = []) => ({
    bind: (...a: unknown[]) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => { db.prepare(sql).run(...(args as never[])); return { success: true, meta: {} }; },
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
  });
  return { raw: db, prepare: (sql: string) => stmt(sql), batch: async (list: { run: () => Promise<unknown> }[]) => { for (const s of list) await s.run(); return []; } };
}

type Reply = { error?: string; account?: { id: string; email: string; email_verified: boolean; name: string } };
function makeEnv(reply: Reply, extra: Record<string, unknown> = {}) {
  const calls: unknown[] = [];
  const seen: [string, string][] = [];
  const DB = makeDb();
  const ACCOUNTS = { exchange: async (b: unknown) => { calls.push(b); return reply; }, seen: async (id: string, site: string) => { seen.push([id, site]); } };
  return { env: { DB, ACCOUNTS, ...extra } as unknown as Env, calls, seen, DB };
}
async function call(env: Env, method: string, path: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await handle(new Request(`https://api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, path);
    return { status: res.status, data: res.status === 204 ? null : await res.json() as Record<string, any> };
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, data: { error: err.code } as Record<string, any> };
    throw err;
  }
}
const good = { code: "c".repeat(43), code_verifier: "v".repeat(43), redirect_uri: "https://xxnoelw.github.io/firmadesk/" };
const acct = (id: string, email: string, name = "Noel Example", verified = true): Reply => ({ account: { id, email, email_verified: verified, name } });

test("new EDUW person gets a FirmaDesk account with their EDUW name; visits counted", async () => {
  const { env, calls, seen } = makeEnv(acct("E1", "New@Example.com"));
  const r = await call(env, "POST", "/api/eduw-login", good);
  assert.equal(r.status, 200);
  assert.equal(r.data.user.email, "new@example.com");
  assert.equal(r.data.user.display_name, "Noel Example");
  assert.deepEqual(calls[0], { client_id: "firmadesk", ...good });
  const me = await call(env, "GET", "/api/me", undefined, r.data.token);
  assert.equal(me.status, 200);
  assert.deepEqual(seen, [["E1", "firmadesk"]]);
});

test("same EDUW person returns to the same account", async () => {
  const { env, DB } = makeEnv(acct("E2", "a@example.com"));
  const a = await call(env, "POST", "/api/eduw-login", good);
  const b = await call(env, "POST", "/api/eduw-login", good);
  assert.equal(a.data.user.id, b.data.user.id);
  assert.equal((DB.raw.prepare("SELECT COUNT(*) n FROM users").get() as { n: number }).n, 1);
});

test("password sign-up and log-in are off in production", async () => {
  const { env } = makeEnv(acct("E3", "b@example.com"));
  for (const path of ["/api/register", "/api/login"]) {
    const r = await call(env, "POST", path, { email: "b@example.com", password: "password123", display_name: "Bee" });
    assert.equal(r.status, 410);
    assert.equal(r.data.error, "use_eduw");
  }
});

test("refuses unverified email, bad codes, foreign redirects and taken links", async () => {
  assert.equal((await call(makeEnv(acct("E4", "u@example.com", "U", false)).env, "POST", "/api/eduw-login", good)).status, 403);
  assert.equal((await call(makeEnv({ error: "invalid_grant" }).env, "POST", "/api/eduw-login", good)).status, 401);
  const f = makeEnv(acct("E5", "f@example.com"));
  assert.equal((await call(f.env, "POST", "/api/eduw-login", { ...good, redirect_uri: "https://evil.example/firmadesk/" })).status, 400);
  assert.equal(f.calls.length, 0);
  const t = makeEnv(acct("E6", "x@example.com"));
  t.DB.raw.prepare("INSERT INTO users (id,email,email_normalized,password_hash,password_salt,display_name,language,created_at,eduw_id) VALUES ('u','x@example.com','x@example.com','','','X','en',0,'OTHER')").run();
  assert.equal((await call(t.env, "POST", "/api/eduw-login", good)).status, 409);
});

test("odd EDUW names still give a valid display name", async () => {
  const { env } = makeEnv(acct("E7", "zo@example.com", "Z"));
  const r = await call(env, "POST", "/api/eduw-login", good);
  assert.equal(r.data.user.display_name, "zo");
});
