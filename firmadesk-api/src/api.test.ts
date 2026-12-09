import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const execFileAsync = promisify(execFile);
const PORT = 8791;
const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

let proc: ChildProcess | undefined;
let persist = "";
let logs = "";

async function waitReady(): Promise<void> {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < 90_000) {
    try {
      const res = await fetch(`${BASE}/api/me`);
      if (res.status === 401) return;
      last = `status ${res.status}`;
    } catch (err) {
      last = err instanceof Error ? err.message : "fetch failed";
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`worker not ready (${last})\n${logs.slice(-3000)}`);
}

before(async () => {
  persist = await mkdtemp(path.join(tmpdir(), "firmadesk-"));
  await writeFile(path.join(ROOT, ".dev.vars"), `JOIN_CODE_KEY=${KEY}\nTEST_PASSWORD_AUTH=on\n`);
  await execFileAsync(
    path.join(ROOT, "node_modules", ".bin", "wrangler"),
    ["d1", "migrations", "apply", "firmadesk-db", "--local", "--persist-to", persist],
    { cwd: ROOT, env: { ...process.env, CI: "1" } },
  );
  proc = spawn(
    path.join(ROOT, "node_modules", ".bin", "wrangler"),
    [
      "dev",
      "--local",
      "--port",
      String(PORT),
      "--ip",
      "127.0.0.1",
      "--inspector-port",
      "9239",
      "--persist-to",
      persist,
      "--show-interactive-dev-session",
      "false",
    ],
    { cwd: ROOT, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1" } },
  );
  proc.stdout?.on("data", (chunk) => {
    logs += chunk.toString();
  });
  proc.stderr?.on("data", (chunk) => {
    logs += chunk.toString();
  });
  await waitReady();
});

after(async () => {
  if (proc?.pid) {
    try {
      process.kill(-proc.pid, "SIGTERM");
    } catch {
      proc.kill("SIGTERM");
    }
  }
  if (persist) await rm(persist, { recursive: true, force: true });
});

type ApiResult = { status: number; body: Record<string, unknown> | null; headers: Headers };

async function api(
  method: string,
  pathname: string,
  body?: unknown,
  token?: string,
  extra?: Record<string, string>,
): Promise<ApiResult> {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = typeof body === "string" ? body : JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: payload });
  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (text) parsed = JSON.parse(text) as Record<string, unknown>;
  return { status: res.status, body: parsed, headers: res.headers };
}

function email(label: string): string {
  return `${label}-${Math.random().toString(16).slice(2)}@example.com`;
}

async function register(label: string, display = label): Promise<{ token: string; user: Record<string, unknown> }> {
  const res = await api("POST", "/api/register", {
    email: email(label),
    password: "correct horse",
    display_name: display,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { token: String(res.body?.token), user: res.body?.user as Record<string, unknown> };
}

test("CORS preflight allows the Pages origin and localhost, and hides others", async () => {
  const ok = await fetch(`${BASE}/api/login`, {
    method: "OPTIONS",
    headers: { Origin: "https://xxnoelw.github.io", "Access-Control-Request-Method": "POST" },
  });
  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://xxnoelw.github.io");
  assert.match(ok.headers.get("access-control-allow-methods") ?? "", /POST/);
  assert.match(ok.headers.get("access-control-allow-headers") ?? "", /Authorization/);
  assert.equal(ok.headers.get("access-control-max-age"), "86400");
  assert.equal(ok.headers.get("cache-control"), "no-store");

  const local = await fetch(`${BASE}/api/me`, { headers: { Origin: "http://127.0.0.1:8080" } });
  assert.equal(local.headers.get("access-control-allow-origin"), "http://127.0.0.1:8080");

  const bad = await fetch(`${BASE}/api/login`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
  });
  assert.equal(bad.headers.get("access-control-allow-origin"), null);
});

test("unauthenticated calls return 401 and unknown routes return 404", async () => {
  const me = await api("GET", "/api/me");
  assert.equal(me.status, 401);
  assert.equal(me.body?.error, "unauthorized");
  const missing = await api("GET", "/api/nope");
  assert.equal(missing.status, 404);
  assert.equal(missing.body?.error, "not_found");
  const wrong = await api("POST", "/api/me", {});
  assert.equal(wrong.status, 405);
  assert.equal(wrong.body?.error, "method_not_allowed");
  const badBearer = await api("GET", "/api/me", undefined, undefined, { Authorization: "Bearer nope" });
  assert.equal(badBearer.status, 401);
});

test("register validation, duplicate email, login, me, logout", async () => {
  const badEmail = await api("POST", "/api/register", { email: "nope", password: "correct horse", display_name: "Ada" });
  assert.equal(badEmail.status, 400);
  assert.equal(badEmail.body?.error, "invalid_email");
  const short = await api("POST", "/api/register", { email: email("short"), password: "short", display_name: "Ada" });
  assert.equal(short.body?.error, "password_too_short");
  const long = await api("POST", "/api/register", {
    email: email("long"),
    password: "x".repeat(201),
    display_name: "Ada",
  });
  assert.equal(long.body?.error, "password_too_long");
  const badName = await api("POST", "/api/register", { email: email("name"), password: "correct horse", display_name: "A" });
  assert.equal(badName.body?.error, "invalid_display_name");
  const badLang = await api("POST", "/api/register", {
    email: email("lang"),
    password: "correct horse",
    display_name: "Ada",
    language: "de",
  });
  assert.equal(badLang.body?.error, "invalid_language");
  const empty = await api("POST", "/api/register", "");
  assert.equal(empty.status, 400);
  assert.equal(empty.body?.error, "invalid_json");

  const addr = email("ada");
  const created = await api("POST", "/api/register", {
    email: `  ${addr.toUpperCase()} `,
    password: "correct horse",
    display_name: "  Ada   Lovelace ",
    language: "en",
  });
  assert.equal(created.status, 201);
  const token = String(created.body?.token);
  assert.match(token, /^[A-Za-z0-9_-]{20,200}$/);
  const user = created.body?.user as Record<string, unknown>;
  assert.equal(user.email, addr);
  assert.equal(user.display_name, "Ada Lovelace");
  assert.equal(user.language, "en");

  const dup = await api("POST", "/api/register", { email: addr, password: "correct horse", display_name: "Ada" });
  assert.equal(dup.status, 409);
  assert.equal(dup.body?.error, "email_taken");

  const unknown = await api("POST", "/api/login", { email: email("missing"), password: "correct horse" });
  const wrong = await api("POST", "/api/login", { email: addr, password: "wrong horse!" });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.body?.error, "invalid_credentials");
  assert.equal(unknown.body?.message, wrong.body?.message);

  const logged = await api("POST", "/api/login", { email: addr, password: "correct horse" });
  assert.equal(logged.status, 200);
  const token2 = String(logged.body?.token);
  assert.notEqual(token2, token);

  const who = await api("GET", "/api/me", undefined, token2);
  assert.equal(who.status, 200);
  assert.equal((who.body?.user as Record<string, unknown>).display_name, "Ada Lovelace");

  const patched = await api("PATCH", "/api/me", { display_name: "Ada K", language: "hu" }, token2);
  assert.equal(patched.status, 200);
  assert.equal((patched.body?.user as Record<string, unknown>).display_name, "Ada K");
  assert.equal((patched.body?.user as Record<string, unknown>).language, "hu");

  const badCurrent = await api(
    "PATCH",
    "/api/me",
    { password: "new password", current_password: "not-the-password" },
    token2,
  );
  assert.equal(badCurrent.status, 401);
  const changed = await api(
    "PATCH",
    "/api/me",
    { password: "new password", current_password: "correct horse" },
    token2,
  );
  assert.equal(changed.status, 200);
  const oldLogin = await api("POST", "/api/login", { email: addr, password: "correct horse" });
  assert.equal(oldLogin.status, 401);
  const newLogin = await api("POST", "/api/login", { email: addr, password: "new password" });
  assert.equal(newLogin.status, 200);

  const bye = await api("POST", "/api/logout", undefined, token);
  assert.equal(bye.status, 204);
  assert.equal(bye.body, null);
  const afterLogout = await api("GET", "/api/me", undefined, token);
  assert.equal(afterLogout.status, 401);
  const again = await api("POST", "/api/logout", undefined, token);
  assert.equal(again.status, 204);
  const still = await api("GET", "/api/me", undefined, token2);
  assert.equal(still.status, 200);
});

test("companies, join codes, permissions, transfer, and delete", async () => {
  const owner = await register("owner", "Kiss Noel");
  const worker = await register("worker", "Tóth Anna");
  const other = await register("other", "Másik Béla");

  const created = await api("POST", "/api/companies", { name: "  Iskolai büfé  " }, owner.token);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const company = created.body?.company as Record<string, unknown>;
  const join = created.body?.join_code as Record<string, unknown>;
  const companyId = String(company.id);
  const code = String(join.code);
  assert.equal(company.role, "owner");
  assert.equal(company.member_count, 1);
  assert.equal(company.ai_enabled, false);
  assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);

  const list = await api("GET", "/api/companies", undefined, owner.token);
  assert.equal(list.status, 200);
  const companies = list.body?.companies as Record<string, unknown>[];
  assert.equal(companies.length, 1);
  assert.equal(companies[0]?.role, "owner");
  assert.equal(companies[0]?.name, "Iskolai büfé");

  const home = await api("GET", `/api/companies/${companyId}`, undefined, owner.token);
  assert.equal(home.status, 200);
  const homeBody = home.body?.home as Record<string, unknown>;
  assert.equal((homeBody.join_code as Record<string, unknown>).code, code);
  assert.deepEqual(homeBody.money, {
    this_month_income: 0,
    this_month_expense: 0,
    this_month_net: 0,
    cash_position: 0,
  });

  const preview = await api("POST", "/api/joins/preview", { code: code.toLowerCase() }, worker.token);
  assert.equal(preview.status, 200);
  assert.deepEqual(Object.keys(preview.body ?? {}).sort(), ["company_name", "member_count", "owner_display_name"]);
  assert.equal(preview.body?.company_name, "Iskolai büfé");
  assert.equal(preview.body?.owner_display_name, "Kiss Noel");
  assert.equal(preview.body?.member_count, 1);

  const joined = await api("POST", "/api/joins", { code: ` ${code.slice(0, 4)} ${code.slice(5)} ` }, worker.token);
  assert.equal(joined.status, 201, JSON.stringify(joined.body));
  assert.equal((joined.body?.membership as Record<string, unknown>).role, "worker");
  assert.equal((joined.body?.company as Record<string, unknown>).role, "worker");

  const again = await api("POST", "/api/joins", { code }, worker.token);
  assert.equal(again.status, 409);
  assert.equal(again.body?.error, "already_member");

  const workerHome = await api("GET", `/api/companies/${companyId}`, undefined, worker.token);
  const workerHomeBody = workerHome.body?.home as Record<string, unknown>;
  assert.equal("join_code" in workerHomeBody, false);
  assert.equal("money" in workerHomeBody, false);
  assert.equal(JSON.stringify(workerHome.body).includes(code), false);

  const hidden = await api("GET", `/api/companies/${companyId}/join-code`, undefined, worker.token);
  assert.equal(hidden.status, 403);
  const workerMembers = await api("GET", `/api/companies/${companyId}/members`, undefined, worker.token);
  const workerList = workerMembers.body?.members as Record<string, unknown>[];
  assert.equal(workerList.some((member) => "email" in member), false);

  const ownerMembers = await api("GET", `/api/companies/${companyId}/members`, undefined, owner.token);
  const ownerList = ownerMembers.body?.members as Record<string, unknown>[];
  assert.equal(ownerList[0]?.role, "owner");
  assert.equal(ownerList.every((member) => typeof member.email === "string"), true);

  const typo = await api("POST", "/api/joins/preview", { code: "7K2M-Q9PL" }, other.token);
  assert.equal(typo.status, 404);
  assert.equal(typo.body?.error, "invalid_code");
  assert.equal(typo.body?.message, "Invalid or revoked code.");
  const malformed = await api("POST", "/api/joins/preview", { code: "OOOO-OOOO" }, other.token);
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body?.error, "invalid_code_format");

  const stranger = await api("GET", `/api/companies/${companyId}`, undefined, other.token);
  assert.equal(stranger.status, 404);
  assert.equal(stranger.body?.error, "not_found");

  const promoted = await api("PATCH", `/api/companies/${companyId}/members/${worker.user.id}`, { role: "manager" }, owner.token);
  assert.equal(promoted.status, 200);
  assert.equal((promoted.body?.member as Record<string, unknown>).role, "manager");
  const managerCode = await api("GET", `/api/companies/${companyId}/join-code`, undefined, worker.token);
  assert.equal(managerCode.status, 200);
  assert.equal((managerCode.body as Record<string, unknown>).code, code);
  const managerRotate = await api("POST", `/api/companies/${companyId}/join-code/rotate`, undefined, worker.token);
  assert.equal(managerRotate.status, 403);
  const managerRole = await api(
    "PATCH",
    `/api/companies/${companyId}/members/${other.user.id}`,
    { role: "worker" },
    worker.token,
  );
  assert.equal(managerRole.status, 404);

  const demoted = await api("PATCH", `/api/companies/${companyId}/members/${worker.user.id}`, { role: "worker" }, owner.token);
  assert.equal((demoted.body?.member as Record<string, unknown>).role, "worker");
  const setOwner = await api("PATCH", `/api/companies/${companyId}/members/${worker.user.id}`, { role: "owner" }, owner.token);
  assert.equal(setOwner.status, 400);
  assert.equal(setOwner.body?.error, "invalid_role");
  const demoteSelf = await api("PATCH", `/api/companies/${companyId}/members/${owner.user.id}`, { role: "worker" }, owner.token);
  assert.equal(demoteSelf.status, 403);
  assert.equal(demoteSelf.body?.error, "cannot_modify_owner");

  await api("PATCH", `/api/companies/${companyId}/members/${worker.user.id}`, { role: "manager" }, owner.token);
  const second = await register("second", "Nagy Dóra");
  const joinedSecond = await api("POST", "/api/joins", { code }, second.token);
  assert.equal(joinedSecond.status, 201);
  const managerChangesRole = await api(
    "PATCH",
    `/api/companies/${companyId}/members/${second.user.id}`,
    { role: "manager" },
    worker.token,
  );
  assert.equal(managerChangesRole.status, 403);
  assert.equal(managerChangesRole.body?.error, "forbidden");
  const removeManager = await api("DELETE", `/api/companies/${companyId}/members/${worker.user.id}`, undefined, second.token);
  assert.equal(removeManager.status, 403);
  await api("PATCH", `/api/companies/${companyId}/members/${second.user.id}`, { role: "manager" }, owner.token);
  await api("PATCH", `/api/companies/${companyId}/members/${worker.user.id}`, { role: "worker" }, owner.token);
  const managerRemovesWorker = await api(
    "DELETE",
    `/api/companies/${companyId}/members/${worker.user.id}`,
    undefined,
    second.token,
  );
  assert.equal(managerRemovesWorker.status, 204);
  const managerRemovesManager = await api(
    "DELETE",
    `/api/companies/${companyId}/members/${owner.user.id}`,
    undefined,
    second.token,
  );
  assert.equal(managerRemovesManager.status, 403);
  assert.equal(managerRemovesManager.body?.error, "cannot_modify_owner");

  const rejoined = await api("POST", "/api/joins", { code }, worker.token);
  assert.equal(rejoined.status, 201);
  const ownerLeave = await api("DELETE", `/api/companies/${companyId}/members/${owner.user.id}`, undefined, owner.token);
  assert.equal(ownerLeave.status, 409);
  assert.equal(ownerLeave.body?.error, "owner_must_transfer");

  const transferred = await api(
    "POST",
    `/api/companies/${companyId}/transfer`,
    { new_owner_user_id: worker.user.id },
    owner.token,
  );
  assert.equal(transferred.status, 200, JSON.stringify(transferred.body));
  assert.equal(transferred.body?.role, "manager");
  const afterTransfer = await api("GET", `/api/companies/${companyId}/members`, undefined, worker.token);
  const roles = (afterTransfer.body?.members as Record<string, unknown>[]).filter((member) => member.role === "owner");
  assert.equal(roles.length, 1);
  assert.equal(roles[0]?.user_id, worker.user.id);

  const formerCanLeave = await api("DELETE", `/api/companies/${companyId}/members/${owner.user.id}`, undefined, owner.token);
  assert.equal(formerCanLeave.status, 204);
  const gone = await api("GET", `/api/companies/${companyId}`, undefined, owner.token);
  assert.equal(gone.status, 404);

  const rotated = await api("POST", `/api/companies/${companyId}/join-code/rotate`, undefined, worker.token);
  assert.equal(rotated.status, 200);
  const newCode = String((rotated.body as Record<string, unknown>).code);
  assert.notEqual(newCode, code);
  assert.equal((rotated.body as Record<string, unknown>).use_count, 0);
  const oldPreview = await api("POST", "/api/joins/preview", { code }, other.token);
  assert.equal(oldPreview.status, 404);
  assert.equal(oldPreview.body?.message, "Invalid or revoked code.");
  const newPreview = await api("POST", "/api/joins/preview", { code: newCode }, other.token);
  assert.equal(newPreview.status, 200);

  const renamed = await api("PATCH", `/api/companies/${companyId}`, { name: "Új büfé" }, worker.token);
  assert.equal(renamed.status, 200);
  assert.equal((renamed.body?.company as Record<string, unknown>).name, "Új büfé");
  const managerRename = await api("PATCH", `/api/companies/${companyId}`, { name: "Tiltott" }, second.token);
  assert.equal(managerRename.status, 403);
  const badDelete = await api("DELETE", `/api/companies/${companyId}`, { confirm_name: "rossz" }, worker.token);
  assert.equal(badDelete.status, 400);
  assert.equal(badDelete.body?.error, "invalid_field");
  const deleted = await api("DELETE", `/api/companies/${companyId}`, { confirm_name: "Új büfé" }, worker.token);
  assert.equal(deleted.status, 204);
  const ownerListAfter = await api("GET", "/api/companies", undefined, worker.token);
  const managerListAfter = await api("GET", "/api/companies", undefined, second.token);
  assert.equal((ownerListAfter.body?.companies as unknown[]).length, 0);
  assert.equal((managerListAfter.body?.companies as unknown[]).length, 0);
  const deadCode = await api("POST", "/api/joins/preview", { code: newCode }, other.token);
  assert.equal(deadCode.status, 404);
});

test("owned-company cap is 20", async () => {
  const user = await register("cap", "Cap Owner");
  for (let i = 0; i < 20; i++) {
    const ip = `10.1.0.${i + 1}`;
    const res = await api("POST", "/api/companies", { name: `Cég ${i + 1}` }, user.token, { "CF-Connecting-IP": ip });
    assert.equal(res.status, 201, `create ${i} -> ${res.status} ${JSON.stringify(res.body)}`);
  }
  const over = await api("POST", "/api/companies", { name: "Túl sok" }, user.token, { "CF-Connecting-IP": "10.9.9.9" });
  assert.equal(over.status, 409);
  assert.equal(over.body?.error, "company_limit");
});

test("ten failed logins are rejected and the eleventh is rate limited", async () => {
  const addr = email("limit");
  await api("POST", "/api/register", { email: addr, password: "correct horse", display_name: "Limit" });
  for (let i = 0; i < 10; i++) {
    const res = await api("POST", "/api/login", { email: addr, password: "wrong horse!" });
    assert.equal(res.status, 401, `attempt ${i + 1} status ${res.status}`);
  }
  const blocked = await api("POST", "/api/login", { email: addr, password: "wrong horse!" });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body?.error, "rate_limited");
  assert.ok(Number(blocked.headers.get("retry-after")) > 0);
});

test("oversized bodies are rejected", async () => {
  const huge = JSON.stringify({ email: "a@b.co", password: "x".repeat(9000), display_name: "Ada" });
  const res = await api("POST", "/api/register", huge);
  assert.equal(res.status, 413);
  assert.equal(res.body?.error, "body_too_large");
});
