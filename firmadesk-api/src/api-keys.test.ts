import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { handle } from "./routes.ts";
import { HttpError } from "./http.ts";
import { deleteByEduwId } from "./account-delete.ts";

const memberNow = new Set<string>();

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
  const ACCOUNTS = { exchange: async (b: unknown) => { calls.push(b); return reply; }, seen: async (id: string, site: string) => { seen.push([id, site]); }, exists: async (id: string) => alive.includes(id), plan: async (id: string) => ({ tier: null, unlocks: id.startsWith("SUPER") ? ["firmadesk"] : [], ultra: id.endsWith("ULTRA"), member: id.startsWith("MEM") || memberNow.has(id) }) };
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


async function setup() {
  const a = makeEnv(acct("MEM1", "boss@example.com"), { JOIN_CODE_KEY: "ab".repeat(32) });
  const login = await call(a.env, "POST", "/api/eduw-login", good);
  const token = login.data.token as string;
  const co = await call(a.env, "POST", "/api/companies", { name: "Agent Kft" }, token);
  const other = await call(a.env, "POST", "/api/companies", { name: "Other Kft" }, token);
  return { ...a, token, companyId: co.data.company.id as string, otherId: other.data.company.id as string };
}

test("a member makes an API key; it is shown once and stored only as a hash", async () => {
  const { env, token, companyId, DB } = await setup();
  const made = await call(env, "POST", `/api/companies/${companyId}/api-keys`, { name: "My agent" }, token);
  assert.equal(made.status, 201);
  assert.match(made.data.key, /^fdk_[A-Za-z0-9_-]{43}$/);
  const stored = DB.raw.prepare("SELECT key_hash, prefix FROM api_keys").get() as { key_hash: string; prefix: string };
  assert.notEqual(stored.key_hash, made.data.key);
  assert.ok(!JSON.stringify(DB.raw.prepare("SELECT * FROM api_keys").all()).includes(made.data.key));
  const list = await call(env, "GET", `/api/companies/${companyId}/api-keys`, undefined, token);
  assert.equal(list.data.keys.length, 1);
  assert.equal(list.data.keys[0].name, "My agent");
  assert.equal(list.data.member, true);
  assert.ok(!JSON.stringify(list.data).includes(made.data.key));
});

test("an API key does everyday work in its own company only", async () => {
  const { env, token, companyId, otherId } = await setup();
  const key = (await call(env, "POST", `/api/companies/${companyId}/api-keys`, { name: "Bot" }, token)).data.key as string;
  const task = await call(env, "POST", `/api/companies/${companyId}/tasks`, { title: "Call the bank" }, key);
  assert.equal(task.status, 201);
  assert.equal((await call(env, "GET", `/api/companies/${companyId}/tasks`, undefined, key)).status, 200);
  assert.equal((await call(env, "GET", `/api/companies/${companyId}`, undefined, key)).status, 200);
  // Other company, settings, members, roles, new keys, account: refused.
  assert.equal((await call(env, "GET", `/api/companies/${otherId}/tasks`, undefined, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "DELETE", `/api/companies/${companyId}`, undefined, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "PATCH", `/api/companies/${companyId}`, { name: "x" }, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "GET", `/api/companies/${companyId}/join-code`, undefined, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "POST", `/api/companies/${companyId}/api-keys`, { name: "more" }, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "GET", `/api/companies/${companyId}/api-keys`, undefined, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "GET", "/api/companies", undefined, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "GET", "/api/me", undefined, key)).data.error, "api_key_scope");
  assert.equal((await call(env, "POST", `/api/companies/${companyId}/roles`, { name: "x" }, key)).data.error, "api_key_scope");
  // A made-up key is refused.
  assert.equal((await call(env, "GET", `/api/companies/${companyId}/tasks`, undefined, "fdk_" + "a".repeat(43))).status, 401);
});

test("deleting a key stops it at once", async () => {
  const { env, token, companyId } = await setup();
  const made = await call(env, "POST", `/api/companies/${companyId}/api-keys`, { name: "Bot" }, token);
  const del = await call(env, "DELETE", `/api/companies/${companyId}/api-keys/${made.data.api_key.id}`, undefined, token);
  assert.equal(del.status, 204);
  assert.equal((await call(env, "GET", `/api/companies/${companyId}/tasks`, undefined, made.data.key)).status, 401);
});

test("without an EDUW membership you can't make keys, and old keys stop working", async () => {
  const a = makeEnv(acct("FREE1", "free@example.com"), { JOIN_CODE_KEY: "ab".repeat(32) });
  const t = (await call(a.env, "POST", "/api/eduw-login", good)).data.token as string;
  const co = (await call(a.env, "POST", "/api/companies", { name: "Free Kft" }, t)).data.company.id as string;
  const list = await call(a.env, "GET", `/api/companies/${co}/api-keys`, undefined, t);
  assert.equal(list.data.member, false);
  assert.equal((await call(a.env, "POST", `/api/companies/${co}/api-keys`, { name: "Bot" }, t)).data.error, "member_required");
  // Was a member, made a key, then the membership ended.
  memberNow.add("FREE1");
  const key = (await call(a.env, "POST", `/api/companies/${co}/api-keys`, { name: "Bot" }, t)).data.key as string;
  assert.equal((await call(a.env, "GET", `/api/companies/${co}/tasks`, undefined, key)).status, 200);
  memberNow.delete("FREE1");
  assert.equal((await call(a.env, "GET", `/api/companies/${co}/tasks`, undefined, key)).data.error, "member_required");
});

test("deleting the EDUW account removes its API keys", async () => {
  const { env, token, companyId, DB } = await setup();
  await call(env, "POST", `/api/companies/${companyId}/api-keys`, { name: "Bot" }, token);
  await deleteByEduwId(env, "MEM1");
  assert.equal((DB.raw.prepare("SELECT COUNT(*) n FROM api_keys").get() as { n: number }).n, 0);
});
