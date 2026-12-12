import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { handle } from "./routes.ts";
import { HttpError } from "./http.ts";
import { deleteByEduwId } from "./account-delete.ts";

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
function makeEnv(reply: Reply, extra: Record<string, unknown> = {}, alive: string[] = ["OTHER"]) {
  const calls: unknown[] = [];
  const seen: [string, string][] = [];
  const DB = makeDb();
  const ACCOUNTS = { exchange: async (b: unknown) => { calls.push(b); return reply; }, seen: async (id: string, site: string) => { seen.push([id, site]); }, exists: async (id: string) => alive.includes(id), plan: async (id: string) => ({ tier: null, unlocks: id.startsWith("SUPER") ? ["firmadesk"] : [], ultra: id.endsWith("ULTRA") }) };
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

const login = async (env: Env) => {
  const r = await call(env, "POST", "/api/eduw-login", good);
  assert.equal(r.status, 200);
  return r.data.token as string;
};
const count = (DB: { raw: DatabaseSync }, sql: string) => (DB.raw.prepare(sql).get() as { n: number }).n;

test("after an EDUW Account is deleted, the same email can sign up again and starts fresh", async () => {
  const t = makeEnv(acct("NEW", "x@example.com"), {}, []);
  t.DB.raw.prepare("INSERT INTO users (id,email,email_normalized,password_hash,password_salt,display_name,language,created_at,eduw_id) VALUES ('old','x@example.com','x@example.com','','','X','en',0,'GONE')").run();
  await login(t.env);
  const rows = t.DB.raw.prepare("SELECT id, eduw_id FROM users WHERE email_normalized = 'x@example.com'").all() as { id: string; eduw_id: string }[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.eduw_id, "NEW");
  assert.notEqual(rows[0]!.id, "old");
});

test("deleting an EDUW Account: own company is deleted, shared company goes to a teammate", async () => {
  // Owner makes two companies; a teammate joins the second one.
  const a = makeEnv(acct("OWN", "owner@example.com"), { JOIN_CODE_KEY: "ab".repeat(32) });
  const ownerToken = await login(a.env);
  const solo = await call(a.env, "POST", "/api/companies", { name: "Solo Kft" }, ownerToken);
  const shared = await call(a.env, "POST", "/api/companies", { name: "Shared Kft" }, ownerToken);
  assert.equal(solo.status, 201);
  const soloId = solo.data.company.id, sharedId = shared.data.company.id;
  await call(a.env, "POST", `/api/companies/${soloId}/tasks`, { title: "Mine" }, ownerToken);
  a.DB.raw.prepare("INSERT INTO users (id,email,email_normalized,password_hash,password_salt,display_name,language,created_at) VALUES ('mate','m@example.com','m@example.com','','','Mate','en',0)").run();
  a.DB.raw.prepare("INSERT INTO memberships (user_id,company_id,role,joined_at) VALUES ('mate',?, 'worker', 1)").run(sharedId);
  await call(a.env, "POST", `/api/companies/${sharedId}/tasks`, { title: "Team task" }, ownerToken);

  assert.equal(await deleteByEduwId(a.env, "OWN"), 1);
  assert.equal(count(a.DB, `SELECT COUNT(*) n FROM companies WHERE id = '${soloId}'`), 0);
  assert.equal(count(a.DB, `SELECT COUNT(*) n FROM tasks WHERE company_id = '${soloId}'`), 0);
  assert.equal(count(a.DB, `SELECT COUNT(*) n FROM memberships WHERE company_id = '${sharedId}' AND user_id = 'mate' AND role = 'owner'`), 1);
  assert.equal(count(a.DB, "SELECT COUNT(*) n FROM sessions"), 0);
  assert.equal(count(a.DB, "SELECT COUNT(*) n FROM users WHERE email_normalized = 'owner@example.com' OR eduw_id = 'OWN'"), 0);
  // The old token no longer works.
  assert.equal((await call(a.env, "GET", "/api/me", undefined, ownerToken)).status, 401);
  // Same email again: a brand-new, empty FirmaDesk account.
  const b = { ...a.env, ACCOUNTS: { ...(a.env.ACCOUNTS as object), exchange: async () => acct("OWN2", "owner@example.com") } } as unknown as Env;
  const again = await call(b, "POST", "/api/eduw-login", good);
  assert.equal(again.status, 200);
  assert.equal((await call(b, "GET", "/api/companies", undefined, again.data.token)).data.companies.length, 0);
});

test("deleting an EDUW Account with nothing shared removes the user row completely", async () => {
  const a = makeEnv(acct("LONE", "lone@example.com"));
  const t = await login(a.env);
  await call(a.env, "POST", "/api/companies", { name: "Lone Kft" }, t);
  await deleteByEduwId(a.env, "LONE");
  assert.equal(count(a.DB, "SELECT COUNT(*) n FROM users"), 0);
  assert.equal(count(a.DB, "SELECT COUNT(*) n FROM companies"), 0);
});

test("AI advisor needs Super Company on the owner's EDUW Account; Ultra gets more messages", async () => {
  for (const [id, has, cap] of [["FREE", false, 15], ["SUPER1", true, 15], ["SUPER-ULTRA", true, 45]] as const) {
    const a = makeEnv(acct(id, `${id.toLowerCase()}@example.com`), { JOIN_CODE_KEY: "ab".repeat(32) });
    const token = await login(a.env);
    const co = await call(a.env, "POST", "/api/companies", { name: "Plan Kft" }, token);
    assert.equal(co.status, 201, JSON.stringify(co.data));
    const cid = co.data.company.id;
    const info = await call(a.env, "GET", `/api/companies/${cid}/ai`, undefined, token);
    assert.equal(info.data.super_company, has);
    assert.match(info.data.upgrade_url, /upgrade\?site=firmadesk/);
    const on = await call(a.env, "PATCH", `/api/companies/${cid}`, { ai_enabled: true }, token);
    assert.equal(on.status, has ? 200 : 403);
    const after = await call(a.env, "GET", `/api/companies/${cid}/ai`, undefined, token);
    assert.equal(after.data.enabled, has);
    assert.equal(after.data.daily_cap, cap);
  }
});
