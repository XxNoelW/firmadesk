import { bearerToken, createSession, publicUser, requireUser, type Role, type UserRow } from "./auth.ts";
import { sha256Hex } from "./bytes.ts";
import { empty, fail, json, MEMBER_CAP, MEMBERSHIP_CAP, OWNED_CAP, readJson } from "./http.ts";
import { allocateCode, decryptCode, hyphenate, joinKeyOrNull, normalizeJoinCode } from "./join-code.ts";
import {
  attachHomeMoney,
  createTransaction,
  deleteTransaction,
  getAnalytics,
  getTransaction,
  listTransactions,
  patchTransaction,
} from "./ledger.ts";
import { passwordMatches, hashPassword } from "./password.ts";
import { clientIp, rateLimit } from "./rate-limit.ts";
import { deleteAiMessages, getAi, listAiMessages, postAiMessage } from "./advisor.ts";
import { postAiEntries } from "./entry-assist.ts";
import { chatOverview, listChatMessages, postChatMessage } from "./chat.ts";
import { type Permission, permissionList, requireAccess, requirePermission } from "./permissions.ts";
import { createRole, deleteRole, listRoles, memberRoleIds, patchRole, putMemberRoles } from "./roles.ts";
import { createTask, deleteTask, listTasks, myOpenTasks, patchTask } from "./tasks.ts";
import { parseCompanyName, parseDisplayName, parseEmail, parseLanguage, parsePassword } from "./validate.ts";

type CompanyRow = {
  id: string;
  name: string;
  created_by: string;
  created_at: number;
  currency: string;
  ai_enabled: number;
};

type MembershipRow = {
  user_id: string;
  company_id: string;
  role: Role;
  joined_at: number;
};

type MemberContext = {
  company: CompanyRow;
  membership: MembershipRow;
  memberCount: number;
};

function asNumber(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

function companyJson(company: CompanyRow, role: Role, memberCount: number, permissions?: Permission[]) {
  const out: Record<string, unknown> = {
    id: company.id,
    name: company.name,
    currency: "USD",
    created_at: company.created_at,
    ai_enabled: company.ai_enabled === 1,
    member_count: memberCount,
    role,
  };
  if (permissions) out.permissions = permissions;
  return out;
}

async function requireJoinKey(env: Env): Promise<string> {
  const key = joinKeyOrNull(env.JOIN_CODE_KEY);
  if (!key) {
    console.error("JOIN_CODE_KEY unset");
    fail(500, "internal_error");
  }
  return key;
}

async function countOf(db: D1Database, sql: string, ...binds: string[]): Promise<number> {
  const row = await db.prepare(sql).bind(...binds).first<{ n: number }>();
  return asNumber(row?.n ?? 0);
}

async function requireMembership(env: Env, userId: string, companyId: string): Promise<MemberContext> {
  const row = await env.DB.prepare(
    `SELECT c.id, c.name, c.created_by, c.created_at, c.currency, c.ai_enabled,
            m.user_id, m.role, m.joined_at,
            (SELECT COUNT(*) FROM memberships WHERE company_id = c.id) AS member_count
     FROM companies c
     JOIN memberships m ON m.company_id = c.id AND m.user_id = ?
     WHERE c.id = ?`,
  )
    .bind(userId, companyId)
    .first<CompanyRow & MembershipRow & { member_count: number }>();
  if (!row) fail(404, "not_found");
  return {
    company: {
      id: row.id,
      name: row.name,
      created_by: row.created_by,
      created_at: row.created_at,
      currency: row.currency,
      ai_enabled: row.ai_enabled,
    },
    membership: {
      user_id: row.user_id,
      company_id: row.id,
      role: row.role,
      joined_at: row.joined_at,
    },
    memberCount: asNumber(row.member_count),
  };
}

type ActiveCode = {
  id: string;
  company_id: string;
  code_ciphertext: string;
  code_iv: string;
  role_on_join: string;
  use_count: number;
  created_at: number;
  expires_at: number | null;
  max_uses: number | null;
  revoked_at: number | null;
  company_name: string;
  owner_display_name: string;
  member_count: number;
};

async function findCode(env: Env, normalized: string): Promise<ActiveCode | null> {
  const hash = await sha256Hex(normalized);
  return env.DB.prepare(
    `SELECT jc.id, jc.company_id, jc.code_ciphertext, jc.code_iv, jc.role_on_join, jc.use_count,
            jc.created_at, jc.expires_at, jc.max_uses, jc.revoked_at,
            c.name AS company_name, u.display_name AS owner_display_name,
            (SELECT COUNT(*) FROM memberships m WHERE m.company_id = c.id) AS member_count
     FROM join_codes jc
     JOIN companies c ON c.id = jc.company_id
     JOIN memberships om ON om.company_id = c.id AND om.role = 'owner'
     JOIN users u ON u.id = om.user_id
     WHERE jc.code_hash = ?`,
  )
    .bind(hash)
    .first<ActiveCode>();
}

function codeUsable(row: ActiveCode, now = Date.now()): boolean {
  if (row.revoked_at != null) return false;
  if (row.expires_at != null && row.expires_at <= now) return false;
  if (row.max_uses != null && row.use_count >= row.max_uses) return false;
  return true;
}

async function enforceLimit(db: D1Database, action: string, request: Request, identity: string) {
  const result = await rateLimit(db, action, clientIp(request), identity);
  if (!result.ok) fail(429, "rate_limited", undefined, { "Retry-After": String(result.retryAfter) });
}

// Sign-up and password log-in are off in production: FirmaDesk uses EDUW Account
// (one account for every EDUW site). The local test suite still uses them.
function passwordAuthAllowed(env: Env): void {
  if (env.TEST_PASSWORD_AUTH !== "on") fail(410, "use_eduw");
}

// The only addresses EDUW may send people back to for FirmaDesk.
const EDUW_REDIRECTS = ["https://xxnoelw.github.io/firmadesk/"];
const LOCAL_REDIRECT = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//;

// "Sign in with EDUW": the browser brings a one-time code from the EDUW Account
// page; we swap it (with the PKCE verifier) for the person, then start a
// normal FirmaDesk session.
async function eduwLogin(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  const code = body.code, verifier = body.code_verifier, redirectUri = body.redirect_uri;
  if (typeof code !== "string" || !/^[A-Za-z0-9_-]{20,200}$/.test(code)) fail(400, "eduw_failed");
  if (typeof verifier !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) fail(400, "eduw_failed");
  if (typeof redirectUri !== "string" || !(EDUW_REDIRECTS.some((r) => redirectUri.startsWith(r)) || LOCAL_REDIRECT.test(redirectUri))) fail(400, "eduw_failed");
  await enforceLimit(env.DB, "eduw", request, "-");
  if (!env.ACCOUNTS) fail(503, "eduw_failed");
  const data = await env.ACCOUNTS.exchange({ client_id: "firmadesk", code, code_verifier: verifier, redirect_uri: redirectUri });
  const account = data?.account;
  if (!account || typeof account.id !== "string") fail(401, "eduw_failed");
  const email = parseEmail(account.email);
  if (!email) fail(401, "eduw_failed");
  if (!account.email_verified) fail(403, "eduw_unverified");

  const cols = "id, email, email_normalized, password_hash, password_salt, display_name, language, created_at";
  let user = await env.DB.prepare(`SELECT ${cols} FROM users WHERE eduw_id = ?`).bind(account.id).first<UserRow>();
  if (!user) {
    const existing = await env.DB.prepare(`SELECT ${cols}, eduw_id FROM users WHERE email_normalized = ?`).bind(email).first<UserRow & { eduw_id: string | null }>();
    if (existing) {
      // Same verified email already has a FirmaDesk account: link it, keep its companies.
      if (existing.eduw_id && existing.eduw_id !== account.id) fail(409, "eduw_failed");
      await env.DB.prepare("UPDATE users SET eduw_id = ? WHERE id = ? AND eduw_id IS NULL").bind(account.id, existing.id).run();
      user = existing;
    } else {
      const now = Date.now();
      const raw = typeof account.name === "string" ? account.name : "";
      const displayName = parseDisplayName(raw.slice(0, 40)) ?? parseDisplayName(email.split("@")[0]!.slice(0, 40)) ?? "EDUW user";
      user = { id: crypto.randomUUID(), email, email_normalized: email, password_hash: "", password_salt: "", display_name: displayName, language: "en", created_at: now };
      try {
        await env.DB.prepare(
          `INSERT INTO users (id, email, email_normalized, password_hash, password_salt, display_name, language, created_at, eduw_id)
           VALUES (?, ?, ?, '', '', ?, 'en', ?, ?)`,
        ).bind(user.id, email, email, displayName, now, account.id).run();
      } catch (err) {
        if (err instanceof Error && err.message.includes("UNIQUE")) fail(409, "eduw_failed");
        throw err;
      }
    }
  }
  const now = Date.now();
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?").bind(user.id, now).run();
  const token = await createSession(env.DB, user.id, now);
  return json(200, { token, user: publicUser(user) });
}

async function register(request: Request, env: Env): Promise<Response> {
  passwordAuthAllowed(env);
  const body = await readJson(request);
  const email = parseEmail(body.email);
  if (!email) fail(400, "invalid_email");
  const password = parsePassword(body.password);
  if (!password.ok) fail(400, password.code);
  const displayName = parseDisplayName(body.display_name);
  if (!displayName) fail(400, "invalid_display_name");
  const language = parseLanguage(body.language);
  if (language === "invalid") fail(400, "invalid_language");
  await enforceLimit(env.DB, "register", request, email);
  const existing = await env.DB.prepare("SELECT id FROM users WHERE email_normalized = ?").bind(email).first();
  if (existing) fail(409, "email_taken");
  const hashed = await hashPassword(password.password);
  const now = Date.now();
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO users (id, email, email_normalized, password_hash, password_salt, display_name, language, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(id, email, email, hashed.hash, hashed.salt, displayName, language === "missing" ? "en" : language, now)
      .run();
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("UNIQUE")) fail(409, "email_taken");
    throw err;
  }
  const user: UserRow = {
    id,
    email,
    email_normalized: email,
    password_hash: hashed.hash,
    password_salt: hashed.salt,
    display_name: displayName,
    language: language === "missing" ? "en" : language,
    created_at: now,
  };
  const token = await createSession(env.DB, id, now);
  return json(201, { token, user: publicUser(user) });
}

async function login(request: Request, env: Env): Promise<Response> {
  passwordAuthAllowed(env);
  const body = await readJson(request);
  const email = parseEmail(body.email);
  if (!email) fail(400, "invalid_email");
  const password = parsePassword(body.password);
  if (!password.ok) fail(400, password.code);
  await enforceLimit(env.DB, "login", request, email);
  const user = await env.DB.prepare(
    "SELECT id, email, email_normalized, password_hash, password_salt, display_name, language, created_at FROM users WHERE email_normalized = ?",
  )
    .bind(email)
    .first<UserRow>();
  const ok = await passwordMatches(password.password, user);
  if (!ok || !user) fail(401, "invalid_credentials");
  const now = Date.now();
  await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?").bind(user.id, now).run();
  const token = await createSession(env.DB, user.id, now);
  return json(200, { token, user: publicUser(user) });
}

async function logout(request: Request, env: Env): Promise<Response> {
  const token = bearerToken(request);
  if (!token) fail(401, "unauthorized");
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(tokenHash).run();
  return empty();
}

async function me(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env);
  // Counts as a visit on the PayHub Accounts tab (same visit within 30 minutes).
  try {
    const row = await env.DB.prepare("SELECT eduw_id FROM users WHERE id = ?").bind(user.id).first<{ eduw_id: string | null }>();
    if (row?.eduw_id && env.ACCOUNTS) await env.ACCOUNTS.seen(row.eduw_id, "firmadesk");
  } catch {
    // Visit counting must never block FirmaDesk.
  }
  return json(200, { user: publicUser(user) });
}

async function patchMe(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env);
  const body = await readJson(request);
  let displayName = user.display_name;
  let language = user.language;
  if ("display_name" in body) {
    const parsed = parseDisplayName(body.display_name);
    if (!parsed) fail(400, "invalid_display_name");
    displayName = parsed;
  }
  if ("language" in body) {
    const parsed = parseLanguage(body.language);
    if (parsed === "missing" || parsed === "invalid") fail(400, "invalid_language");
    language = parsed;
  }
  const wantsPassword = "password" in body || "current_password" in body;
  let nextHash = user.password_hash;
  let nextSalt = user.password_salt;
  if (wantsPassword) {
    if (!("password" in body) || !("current_password" in body)) fail(400, "invalid_field");
    const next = parsePassword(body.password);
    if (!next.ok) fail(400, next.code);
    const current = parsePassword(body.current_password);
    if (!current.ok) fail(401, "invalid_credentials");
    const ok = await passwordMatches(current.password, user);
    if (!ok) fail(401, "invalid_credentials");
    const hashed = await hashPassword(next.password);
    nextHash = hashed.hash;
    nextSalt = hashed.salt;
  }
  await env.DB.prepare("UPDATE users SET display_name = ?, language = ?, password_hash = ?, password_salt = ? WHERE id = ?")
    .bind(displayName, language, nextHash, nextSalt, user.id)
    .run();
  const updated: UserRow = { ...user, display_name: displayName, language, password_hash: nextHash, password_salt: nextSalt };
  return json(200, { user: publicUser(updated) });
}

async function listCompanies(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env);
  const rows = await env.DB.prepare(
    `SELECT c.id, c.name, c.currency, c.created_at, m.role, m.joined_at,
            (SELECT COUNT(*) FROM memberships m2 WHERE m2.company_id = c.id) AS member_count
     FROM memberships m
     JOIN companies c ON c.id = m.company_id
     WHERE m.user_id = ?
     ORDER BY m.role = 'owner' DESC, c.name COLLATE NOCASE ASC`,
  )
    .bind(user.id)
    .all<{
      id: string;
      name: string;
      currency: string;
      created_at: number;
      role: Role;
      joined_at: number;
      member_count: number;
    }>();
  return json(200, {
    companies: (rows.results ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      currency: row.currency,
      role: row.role,
      member_count: asNumber(row.member_count),
      created_at: row.created_at,
      joined_at: row.joined_at,
    })),
  });
}

async function createCompany(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env);
  const body = await readJson(request);
  const name = parseCompanyName(body.name);
  if (!name) fail(400, "invalid_name");
  await enforceLimit(env.DB, "create_company", request, user.id);
  const owned = await countOf(env.DB, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ? AND role = 'owner'", user.id);
  if (owned >= OWNED_CAP) fail(409, "company_limit");
  const memberships = await countOf(env.DB, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?", user.id);
  if (memberships >= MEMBERSHIP_CAP) fail(409, "membership_limit");
  const key = await requireJoinKey(env);
  const allocated = await allocateCode(env.DB, key);
  const now = Date.now();
  const companyId = crypto.randomUUID();
  const codeId = crypto.randomUUID();
  const company: CompanyRow = {
    id: companyId,
    name,
    created_by: user.id,
    created_at: now,
    currency: "USD",
    ai_enabled: 0,
  };
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO companies (id, name, created_by, created_at, currency, ai_enabled) VALUES (?, ?, ?, ?, 'HUF', 0)",
    ).bind(companyId, name, user.id, now),
    env.DB.prepare("INSERT INTO memberships (user_id, company_id, role, joined_at) VALUES (?, ?, 'owner', ?)").bind(
      user.id,
      companyId,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO join_codes (
         id, company_id, code_hash, code_ciphertext, code_iv, role_on_join, expires_at, max_uses, use_count, revoked_at, created_at, created_by
       ) VALUES (?, ?, ?, ?, ?, 'worker', NULL, NULL, 0, NULL, ?, ?)`,
    ).bind(codeId, companyId, allocated.hash, allocated.ciphertext, allocated.iv, now, user.id),
  ]);
  return json(201, {
    company: companyJson(company, "owner", 1),
    join_code: { code: hyphenate(allocated.plain), role_on_join: "worker" },
  });
}

async function getCompany(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const ctx = await requireMembership(env, user.id, companyId);
  const tasks = await myOpenTasks(env, companyId, user.id);
  const home: Record<string, unknown> = { my_open_tasks: tasks };
  const access = await requireAccess(env, companyId, user.id);
  if (access.permissions.has("invite_people")) {
    const active = await env.DB.prepare(
      `SELECT code_ciphertext, code_iv, role_on_join FROM join_codes
       WHERE company_id = ? AND revoked_at IS NULL AND role_on_join = 'worker'
       ORDER BY created_at DESC LIMIT 1`,
    )
      .bind(companyId)
      .first<{ code_ciphertext: string; code_iv: string; role_on_join: string }>();
    if (active) {
      const key = await requireJoinKey(env);
      const plain = await decryptCode(active.code_ciphertext, active.code_iv, key);
      home.join_code = { code: hyphenate(plain), role_on_join: active.role_on_join };
    }
  }
  if (access.permissions.has("view_money")) await attachHomeMoney(env, companyId, home);
  return json(200, { company: companyJson(ctx.company, ctx.membership.role, ctx.memberCount, permissionList(access)), home });
}

async function patchCompany(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const ctx = await requireMembership(env, user.id, companyId);
  if (ctx.membership.role !== "owner") fail(403, "forbidden");
  const body = await readJson(request);
  const hasName = "name" in body;
  const hasAi = "ai_enabled" in body;
  if (!hasName && !hasAi) fail(400, "invalid_field");
  if (hasName) {
    const name = parseCompanyName(body.name);
    if (!name) fail(400, "invalid_name");
    await env.DB.prepare("UPDATE companies SET name = ? WHERE id = ?").bind(name, companyId).run();
    ctx.company.name = name;
  }
  if (hasAi) {
    if (typeof body.ai_enabled !== "boolean") fail(400, "invalid_field");
    const flag = body.ai_enabled ? 1 : 0;
    await env.DB.prepare("UPDATE companies SET ai_enabled = ? WHERE id = ?").bind(flag, companyId).run();
    ctx.company.ai_enabled = flag;
  }
  return json(200, { company: companyJson(ctx.company, ctx.membership.role, ctx.memberCount) });
}

async function deleteCompany(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const ctx = await requireMembership(env, user.id, companyId);
  if (ctx.membership.role !== "owner") fail(403, "forbidden");
  const body = await readJson(request);
  if (body.confirm_name !== ctx.company.name) {
    fail(400, "invalid_field", "Type the company's exact name to confirm.");
  }
  const tables = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('ai_messages', 'ai_usage', 'chat_messages', 'member_roles', 'company_roles')",
  ).all<{ name: string }>();
  const names = new Set((tables.results ?? []).map((row) => row.name));
  const statements: D1PreparedStatement[] = [];
  if (names.has("ai_usage")) {
    statements.push(env.DB.prepare("DELETE FROM ai_usage WHERE company_id = ?").bind(companyId));
    statements.push(env.DB.prepare("DELETE FROM ai_usage WHERE company_id = ?").bind(`entries:${companyId}`));
  }
  if (names.has("ai_messages")) {
    statements.push(env.DB.prepare("DELETE FROM ai_messages WHERE company_id = ?").bind(companyId));
  }
  for (const table of ["chat_messages", "member_roles", "company_roles"]) {
    if (names.has(table)) statements.push(env.DB.prepare(`DELETE FROM ${table} WHERE company_id = ?`).bind(companyId));
  }
  statements.push(
    env.DB.prepare("DELETE FROM transaction_audit WHERE company_id = ?").bind(companyId),
    env.DB.prepare("DELETE FROM transactions WHERE company_id = ?").bind(companyId),
    env.DB.prepare("DELETE FROM tasks WHERE company_id = ?").bind(companyId),
    env.DB.prepare("DELETE FROM join_codes WHERE company_id = ?").bind(companyId),
    env.DB.prepare("DELETE FROM memberships WHERE company_id = ?").bind(companyId),
    env.DB.prepare("DELETE FROM companies WHERE id = ?").bind(companyId),
  );
  await env.DB.batch(statements);
  return empty();
}

async function transfer(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const ctx = await requireMembership(env, user.id, companyId);
  if (ctx.membership.role !== "owner") fail(403, "forbidden");
  const body = await readJson(request);
  const targetId = body.new_owner_user_id;
  if (typeof targetId !== "string" || targetId.length === 0) fail(400, "invalid_field");
  if (targetId === user.id) fail(400, "invalid_field");
  const target = await env.DB.prepare("SELECT role FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, targetId)
    .first<{ role: Role }>();
  if (!target) fail(404, "not_found");
  if (target.role === "owner") fail(403, "cannot_modify_owner");
  if (target.role !== "manager" && target.role !== "worker") fail(400, "invalid_role");
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE memberships SET role = 'manager' WHERE company_id = ? AND user_id = ? AND role = 'owner'",
    ).bind(companyId, user.id),
    env.DB.prepare(
      "UPDATE memberships SET role = 'owner' WHERE company_id = ? AND user_id = ? AND role IN ('manager', 'worker')",
    ).bind(companyId, targetId),
  ]);
  const owners = await env.DB.prepare("SELECT user_id FROM memberships WHERE company_id = ? AND role = 'owner'")
    .bind(companyId)
    .all<{ user_id: string }>();
  if ((owners.results ?? []).length !== 1 || owners.results?.[0]?.user_id !== targetId) {
    console.error("transfer invariant failed");
    fail(500, "internal_error");
  }
  const memberCount = await countOf(env.DB, "SELECT COUNT(*) AS n FROM memberships WHERE company_id = ?", companyId);
  return json(200, { company: companyJson(ctx.company, "manager", memberCount), role: "manager" });
}

async function previewJoin(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env);
  const body = await readJson(request);
  await enforceLimit(env.DB, "join_preview", request, user.id);
  const code = normalizeJoinCode(body.code);
  if (!code) fail(400, "invalid_code_format");
  const row = await findCode(env, code);
  if (!row || !codeUsable(row)) fail(404, "invalid_code");
  return json(200, {
    company_name: row.company_name,
    owner_display_name: row.owner_display_name,
    member_count: asNumber(row.member_count),
  });
}

async function joinCompany(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env);
  const body = await readJson(request);
  await enforceLimit(env.DB, "join", request, user.id);
  const code = normalizeJoinCode(body.code);
  if (!code) fail(400, "invalid_code_format");
  const row = await findCode(env, code);
  if (!row || !codeUsable(row)) fail(404, "invalid_code");
  const existing = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND company_id = ?")
    .bind(user.id, row.company_id)
    .first();
  if (existing) fail(409, "already_member");
  const members = asNumber(row.member_count);
  if (members >= MEMBER_CAP) fail(409, "member_limit");
  const mine = await countOf(env.DB, "SELECT COUNT(*) AS n FROM memberships WHERE user_id = ?", user.id);
  if (mine >= MEMBERSHIP_CAP) fail(409, "membership_limit");
  const now = Date.now();
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO memberships (user_id, company_id, role, joined_at) VALUES (?, ?, 'worker', ?)").bind(
        user.id,
        row.company_id,
        now,
      ),
      env.DB.prepare("UPDATE join_codes SET use_count = use_count + 1 WHERE id = ? AND revoked_at IS NULL").bind(row.id),
    ]);
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    if (message.includes("UNIQUE")) fail(409, "already_member");
    throw err;
  }
  const company = await env.DB.prepare(
    "SELECT id, name, created_by, created_at, currency, ai_enabled FROM companies WHERE id = ?",
  )
    .bind(row.company_id)
    .first<CompanyRow>();
  if (!company) fail(404, "invalid_code");
  return json(201, {
    company: companyJson(company, "worker", members + 1),
    membership: { role: "worker", joined_at: now },
  });
}

async function getJoinCode(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMembership(env, user.id, companyId);
  await requirePermission(env, companyId, user.id, "invite_people");
  const row = await env.DB.prepare(
    `SELECT code_ciphertext, code_iv, role_on_join, use_count, created_at FROM join_codes
     WHERE company_id = ? AND revoked_at IS NULL AND role_on_join = 'worker'
     ORDER BY created_at DESC LIMIT 1`,
  )
    .bind(companyId)
    .first<{ code_ciphertext: string; code_iv: string; role_on_join: string; use_count: number; created_at: number }>();
  if (!row) fail(404, "not_found");
  const key = await requireJoinKey(env);
  const plain = await decryptCode(row.code_ciphertext, row.code_iv, key);
  return json(200, {
    code: hyphenate(plain),
    role_on_join: row.role_on_join,
    use_count: row.use_count,
    created_at: row.created_at,
  });
}

async function rotateJoinCode(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const ctx = await requireMembership(env, user.id, companyId);
  if (ctx.membership.role !== "owner") fail(403, "forbidden");
  await enforceLimit(env.DB, "rotate_code", request, user.id);
  const key = await requireJoinKey(env);
  const allocated = await allocateCode(env.DB, key);
  const now = Date.now();
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare(
      "UPDATE join_codes SET revoked_at = ? WHERE company_id = ? AND revoked_at IS NULL AND role_on_join = 'worker'",
    ).bind(now, companyId),
    env.DB.prepare(
      `INSERT INTO join_codes (
         id, company_id, code_hash, code_ciphertext, code_iv, role_on_join, expires_at, max_uses, use_count, revoked_at, created_at, created_by
       ) VALUES (?, ?, ?, ?, ?, 'worker', NULL, NULL, 0, NULL, ?, ?)`,
    ).bind(id, companyId, allocated.hash, allocated.ciphertext, allocated.iv, now, user.id),
  ]);
  return json(200, { code: hyphenate(allocated.plain), role_on_join: "worker", use_count: 0, created_at: now });
}

function memberJson(
  row: { user_id: string; display_name: string; role: Role; joined_at: number; email: string },
  includeEmail: boolean,
) {
  const member: Record<string, unknown> = {
    user_id: row.user_id,
    display_name: row.display_name,
    role: row.role,
    joined_at: row.joined_at,
  };
  if (includeEmail) member.email = row.email;
  return member;
}

async function listMembers(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const ctx = await requireMembership(env, user.id, companyId);
  const rows = await env.DB.prepare(
    `SELECT m.user_id, m.role, m.joined_at, u.display_name, u.email
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.company_id = ?
     ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, u.display_name COLLATE NOCASE ASC`,
  )
    .bind(companyId)
    .all<{ user_id: string; role: Role; joined_at: number; display_name: string; email: string }>();
  const access = await requireAccess(env, companyId, user.id);
  const includeEmail = access.permissions.has("invite_people");
  const roleIds = await memberRoleIds(env, companyId);
  return json(200, {
    members: (rows.results ?? []).map((row) => ({ ...memberJson(row, includeEmail), custom_role_ids: roleIds.get(row.user_id) ?? [] })),
  });
}

async function patchMember(request: Request, env: Env, companyId: string, targetId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMembership(env, user.id, companyId);
  const caller = await env.DB.prepare("SELECT role FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, user.id)
    .first<{ role: Role }>();
  const target = await env.DB.prepare(
    `SELECT m.user_id, m.role, m.joined_at, u.display_name, u.email
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.company_id = ? AND m.user_id = ?`,
  )
    .bind(companyId, targetId)
    .first<{ user_id: string; role: Role; joined_at: number; display_name: string; email: string }>();
  if (!target || !caller) fail(404, "not_found");
  if (target.role === "owner") fail(403, "cannot_modify_owner");
  if (caller.role !== "owner") fail(403, "forbidden");
  const body = await readJson(request);
  if (body.role !== "manager" && body.role !== "worker") fail(400, "invalid_role");
  await env.DB.prepare("UPDATE memberships SET role = ? WHERE company_id = ? AND user_id = ?")
    .bind(body.role, companyId, targetId)
    .run();
  target.role = body.role;
  return json(200, { member: memberJson(target, true) });
}

async function deleteMember(request: Request, env: Env, companyId: string, targetId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMembership(env, user.id, companyId);
  const caller = await env.DB.prepare("SELECT role FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, user.id)
    .first<{ role: Role }>();
  const target = await env.DB.prepare("SELECT user_id, role FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, targetId)
    .first<{ user_id: string; role: Role }>();
  if (!caller || !target) fail(404, "not_found");
  const removeMembership = () =>
    env.DB.batch([
      env.DB.prepare("DELETE FROM member_roles WHERE company_id = ? AND user_id = ?").bind(companyId, targetId),
      env.DB.prepare("DELETE FROM memberships WHERE company_id = ? AND user_id = ?").bind(companyId, targetId),
    ]);
  if (target.user_id === user.id) {
    if (target.role === "owner") fail(409, "owner_must_transfer");
    await removeMembership();
    return empty();
  }
  if (target.role === "owner") fail(403, "cannot_modify_owner");
  const access = await requireAccess(env, companyId, user.id);
  const allowed =
    (caller.role === "owner" && (target.role === "manager" || target.role === "worker")) ||
    (access.permissions.has("remove_members") && target.role === "worker");
  if (!allowed) fail(403, "forbidden");
  await removeMembership();
  return empty();
}

type Route = {
  method: string;
  re: RegExp;
  handler: (request: Request, env: Env, groups: RegExpMatchArray) => Promise<Response>;
};

const routes: Route[] = [
  { method: "POST", re: /^\/api\/register$/, handler: (req, env) => register(req, env) },
  { method: "POST", re: /^\/api\/login$/, handler: (req, env) => login(req, env) },
  { method: "POST", re: /^\/api\/eduw-login$/, handler: (req, env) => eduwLogin(req, env) },
  { method: "POST", re: /^\/api\/logout$/, handler: (req, env) => logout(req, env) },
  { method: "GET", re: /^\/api\/me$/, handler: (req, env) => me(req, env) },
  { method: "PATCH", re: /^\/api\/me$/, handler: (req, env) => patchMe(req, env) },
  { method: "GET", re: /^\/api\/companies$/, handler: (req, env) => listCompanies(req, env) },
  { method: "POST", re: /^\/api\/companies$/, handler: (req, env) => createCompany(req, env) },
  { method: "POST", re: /^\/api\/joins\/preview$/, handler: (req, env) => previewJoin(req, env) },
  { method: "POST", re: /^\/api\/joins$/, handler: (req, env) => joinCompany(req, env) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)$/, handler: (req, env, m) => getCompany(req, env, m[1]!) },
  { method: "PATCH", re: /^\/api\/companies\/([^/]+)$/, handler: (req, env, m) => patchCompany(req, env, m[1]!) },
  { method: "DELETE", re: /^\/api\/companies\/([^/]+)$/, handler: (req, env, m) => deleteCompany(req, env, m[1]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/transfer$/, handler: (req, env, m) => transfer(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/join-code$/, handler: (req, env, m) => getJoinCode(req, env, m[1]!) },
  {
    method: "POST",
    re: /^\/api\/companies\/([^/]+)\/join-code\/rotate$/,
    handler: (req, env, m) => rotateJoinCode(req, env, m[1]!),
  },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/transactions$/, handler: (req, env, m) => listTransactions(req, env, m[1]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/transactions$/, handler: (req, env, m) => createTransaction(req, env, m[1]!) },
  {
    method: "GET",
    re: /^\/api\/companies\/([^/]+)\/transactions\/([^/]+)$/,
    handler: (req, env, m) => getTransaction(req, env, m[1]!, m[2]!),
  },
  {
    method: "PATCH",
    re: /^\/api\/companies\/([^/]+)\/transactions\/([^/]+)$/,
    handler: (req, env, m) => patchTransaction(req, env, m[1]!, m[2]!),
  },
  {
    method: "DELETE",
    re: /^\/api\/companies\/([^/]+)\/transactions\/([^/]+)$/,
    handler: (req, env, m) => deleteTransaction(req, env, m[1]!, m[2]!),
  },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/analytics$/, handler: (req, env, m) => getAnalytics(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/tasks$/, handler: (req, env, m) => listTasks(req, env, m[1]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/tasks$/, handler: (req, env, m) => createTask(req, env, m[1]!) },
  {
    method: "PATCH",
    re: /^\/api\/companies\/([^/]+)\/tasks\/([^/]+)$/,
    handler: (req, env, m) => patchTask(req, env, m[1]!, m[2]!),
  },
  {
    method: "DELETE",
    re: /^\/api\/companies\/([^/]+)\/tasks\/([^/]+)$/,
    handler: (req, env, m) => deleteTask(req, env, m[1]!, m[2]!),
  },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/ai$/, handler: (req, env, m) => getAi(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/ai\/messages$/, handler: (req, env, m) => listAiMessages(req, env, m[1]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/ai\/messages$/, handler: (req, env, m) => postAiMessage(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/chat$/, handler: (req, env, m) => chatOverview(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/chat\/messages$/, handler: (req, env, m) => listChatMessages(req, env, m[1]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/chat\/messages$/, handler: (req, env, m) => postChatMessage(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/roles$/, handler: (req, env, m) => listRoles(req, env, m[1]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/roles$/, handler: (req, env, m) => createRole(req, env, m[1]!) },
  { method: "PATCH", re: /^\/api\/companies\/([^/]+)\/roles\/([^/]+)$/, handler: (req, env, m) => patchRole(req, env, m[1]!, m[2]!) },
  { method: "DELETE", re: /^\/api\/companies\/([^/]+)\/roles\/([^/]+)$/, handler: (req, env, m) => deleteRole(req, env, m[1]!, m[2]!) },
  { method: "PUT", re: /^\/api\/companies\/([^/]+)\/members\/([^/]+)\/roles$/, handler: (req, env, m) => putMemberRoles(req, env, m[1]!, m[2]!) },
  { method: "POST", re: /^\/api\/companies\/([^/]+)\/ai\/entries$/, handler: (req, env, m) => postAiEntries(req, env, m[1]!) },
  { method: "DELETE", re: /^\/api\/companies\/([^/]+)\/ai\/messages$/, handler: (req, env, m) => deleteAiMessages(req, env, m[1]!) },
  { method: "GET", re: /^\/api\/companies\/([^/]+)\/members$/, handler: (req, env, m) => listMembers(req, env, m[1]!) },
  {
    method: "PATCH",
    re: /^\/api\/companies\/([^/]+)\/members\/([^/]+)$/,
    handler: (req, env, m) => patchMember(req, env, m[1]!, m[2]!),
  },
  {
    method: "DELETE",
    re: /^\/api\/companies\/([^/]+)\/members\/([^/]+)$/,
    handler: (req, env, m) => deleteMember(req, env, m[1]!, m[2]!),
  },
];

export async function handle(request: Request, env: Env, path: string): Promise<Response> {
  const matches = routes.filter((route) => route.re.test(path));
  if (matches.length === 0) fail(404, "not_found");
  const found = matches.find((route) => route.method === request.method);
  if (!found) fail(405, "method_not_allowed");
  const groups = path.match(found.re);
  if (!groups) fail(404, "not_found");
  return found.handler(request, env, groups);
}
