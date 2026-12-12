// API keys for AI agents — a members-only feature (any EDUW membership:
// Plus, Max or Ultra). A key acts as the person who made it, but:
//  - only inside the one company it was made for,
//  - only for everyday work (money entries, tasks, chat, the AI advisor),
//  - never for company settings, roles, members, join codes or other keys,
//  - and only while that person still has an EDUW membership.
// The key is shown once; only its SHA-256 hash is stored.

import { base64url, sha256Hex } from "./bytes.ts";
import { requireUser, type UserRow } from "./auth.ts";
import { empty, fail, json, readJson } from "./http.ts";
import { requireAccess } from "./permissions.ts";

export const KEY_PREFIX = "fdk_";
export const MAX_KEYS_PER_PERSON = 10;
export const MEMBER_URL = "https://eduw.knoel99-morcik.workers.dev/account/upgrade?site=firmadesk";

// What a key may call. The first group in each pattern is the company id.
const AGENT_ROUTES: { method: string; re: RegExp }[] = [
  { method: "GET", re: /^\/api\/companies\/([^/]+)$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/transactions$/ },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/transactions$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/transactions\/[^/]+$/ },
  { method: "PATCH", re: /^\/api\/companies\/([^/]+)\/transactions\/[^/]+$/ },
  { method: "DELETE", re: /^\/api\/companies\/([^/]+)\/transactions\/[^/]+$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/analytics$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/tasks$/ },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/tasks$/ },
  { method: "PATCH", re: /^\/api\/companies\/([^/]+)\/tasks\/[^/]+$/ },
  { method: "DELETE", re: /^\/api\/companies\/([^/]+)\/tasks\/[^/]+$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/chat$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/chat\/messages$/ },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/chat\/messages$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/members$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/ai$/ },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/ai\/messages$/ },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/ai\/messages$/ },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/ai\/entries$/ },
];

type KeyRow = { id: string; company_id: string; user_id: string; last_used_at: number | null };

export function isApiKey(token: string | null): boolean {
  return !!token && token.startsWith(KEY_PREFIX);
}

function tokenFrom(request: Request): string | null {
  const m = /^Bearer\s+(\S{20,200})$/.exec(request.headers.get("Authorization") ?? "");
  return m ? m[1]! : null;
}

export async function findKey(env: Env, token: string): Promise<KeyRow | null> {
  if (!/^fdk_[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  return env.DB.prepare("SELECT id, company_id, user_id, last_used_at FROM api_keys WHERE key_hash = ?")
    .bind(await sha256Hex(token))
    .first<KeyRow>();
}

/** Any EDUW membership (Plus, Max or Ultra). */
export async function isEduwMember(env: Env, userId: string): Promise<boolean> {
  // Local test runs have no EDUW Account to ask.
  if (!env.ACCOUNTS || env.TEST_PASSWORD_AUTH === "on") return true;
  const row = await env.DB.prepare("SELECT eduw_id FROM users WHERE id = ?").bind(userId).first<{ eduw_id: string | null }>();
  if (!row?.eduw_id) return false;
  try {
    const plan = await env.ACCOUNTS.plan(row.eduw_id);
    return !!plan?.member;
  } catch {
    return false;
  }
}

/**
 * Runs before every route. Session tokens pass straight through; an API key
 * may only reach the agent routes of its own company, and only while its
 * maker is an EDUW member.
 */
export async function apiKeyGate(request: Request, env: Env, path: string): Promise<void> {
  const token = tokenFrom(request);
  if (!isApiKey(token)) return;
  const key = await findKey(env, token!);
  if (!key) fail(401, "unauthorized");
  const route = AGENT_ROUTES.find((r) => r.method === request.method && r.re.test(path));
  if (!route) fail(403, "api_key_scope");
  const companyId = decodeURIComponent(path.match(route.re)![1]!);
  if (companyId !== key.company_id) fail(403, "api_key_scope");
  if (!(await isEduwMember(env, key.user_id))) fail(403, "member_required");
  const now = Date.now();
  if (!key.last_used_at || now - key.last_used_at > 60_000) {
    await env.DB.prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?").bind(now, key.id).run();
  }
}

/** The person an API key acts for (used by requireUser). */
export async function userForKey(env: Env, token: string): Promise<string | null> {
  const key = await findKey(env, token);
  return key ? key.user_id : null;
}

function publicKey(row: { id: string; name: string; prefix: string; created_at: number; last_used_at: number | null; user_id: string; display_name?: string }, me: string) {
  return {
    id: row.id,
    name: row.name,
    preview: row.prefix + "…",
    created_at: row.created_at,
    last_used_at: row.last_used_at,
    mine: row.user_id === me,
    owner_name: row.display_name ?? null,
  };
}

async function sessionOnly(request: Request, env: Env): Promise<UserRow> {
  if (isApiKey(tokenFrom(request))) fail(403, "api_key_scope");
  return requireUser(request, env);
}

// GET /api/companies/:id/api-keys — your keys; the owner sees everyone's.
export async function listApiKeys(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await sessionOnly(request, env);
  const access = await requireAccess(env, companyId, user.id);
  const owner = access.role === "owner";
  const rows = await env.DB.prepare(
    `SELECT k.id, k.name, k.prefix, k.created_at, k.last_used_at, k.user_id, u.display_name
     FROM api_keys k JOIN users u ON u.id = k.user_id
     WHERE k.company_id = ? ${owner ? "" : "AND k.user_id = ?"} ORDER BY k.created_at DESC`,
  ).bind(...(owner ? [companyId] : [companyId, user.id])).all();
  const member = await isEduwMember(env, user.id);
  return json(200, { keys: (rows.results as Parameters<typeof publicKey>[0][]).map((r) => publicKey(r, user.id)), member, upgrade_url: MEMBER_URL });
}

// POST /api/companies/:id/api-keys {name} — returns the key once.
export async function createApiKey(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await sessionOnly(request, env);
  await requireAccess(env, companyId, user.id);
  if (!(await isEduwMember(env, user.id))) fail(403, "member_required");
  const body = await readJson(request);
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 60) : "";
  if (!name) fail(400, "validation_error", "name");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE company_id = ? AND user_id = ?")
    .bind(companyId, user.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_KEYS_PER_PERSON) fail(409, "too_many_keys");
  const key = KEY_PREFIX + base64url(crypto.getRandomValues(new Uint8Array(32)));
  const row = { id: crypto.randomUUID(), name, prefix: key.slice(0, 10), created_at: Date.now(), last_used_at: null, user_id: user.id };
  await env.DB.prepare("INSERT INTO api_keys (id, company_id, user_id, name, key_hash, prefix, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(row.id, companyId, user.id, name, await sha256Hex(key), row.prefix, row.created_at)
    .run();
  return json(201, { key, api_key: publicKey(row, user.id) });
}

// DELETE /api/companies/:id/api-keys/:keyId — your own key, or any key if you own the company.
export async function deleteApiKey(request: Request, env: Env, companyId: string, keyId: string): Promise<Response> {
  const user = await sessionOnly(request, env);
  const access = await requireAccess(env, companyId, user.id);
  const row = await env.DB.prepare("SELECT user_id FROM api_keys WHERE id = ? AND company_id = ?").bind(keyId, companyId).first<{ user_id: string }>();
  if (!row) fail(404, "not_found");
  if (row.user_id !== user.id && access.role !== "owner") fail(403, "forbidden");
  await env.DB.prepare("DELETE FROM api_keys WHERE id = ?").bind(keyId).run();
  return empty(204);
}
