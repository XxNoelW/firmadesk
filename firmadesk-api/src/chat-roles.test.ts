import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const execFileAsync = promisify(execFile);
const PORT = 8799;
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
  throw new Error(`worker not ready (${last})\n${logs.slice(-2000)}`);
}

before(async () => {
  persist = await mkdtemp(path.join(tmpdir(), "firmadesk-chat-"));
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
      "9247",
      "--persist-to",
      persist,
      "--var",
      "AI_MOCK:ok",
      "--show-interactive-dev-session",
      "false",
    ],
    { cwd: ROOT, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CI: "1" } },
  );
  proc.stdout?.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  proc.stderr?.on("data", (chunk: Buffer) => {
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

async function api(method: string, pathname: string, body?: unknown, token?: string): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

async function register(label: string, language = "en"): Promise<{ token: string; id: string }> {
  const res = await api("POST", "/api/register", {
    email: `${label.replace(/\s+/g, "")}-${Math.random().toString(16).slice(2)}@example.com`,
    password: "correct horse",
    display_name: label,
    language,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const user = res.body?.user as Record<string, unknown>;
  return { token: String(res.body?.token), id: String(user.id) };
}

type Co = { id: string; owner: { token: string; id: string }; manager: { token: string; id: string }; worker: { token: string; id: string } };

async function company(): Promise<Co> {
  const owner = await register("Olivia Owner", "en");
  const manager = await register("Max Manager", "en");
  const worker = await register("Wes Worker", "en");
  const created = await api("POST", "/api/companies", { name: "Chat Co" }, owner.token);
  const id = String((created.body?.company as Record<string, unknown>).id);
  const code = String((created.body?.join_code as Record<string, unknown>).code);
  assert.equal((await api("POST", "/api/joins", { code }, manager.token)).status, 201);
  assert.equal((await api("POST", "/api/joins", { code }, worker.token)).status, 201);
  assert.equal((await api("PATCH", `/api/companies/${id}/members/${manager.id}`, { role: "manager" }, owner.token)).status, 200);
  return { id, owner, manager, worker };
}

test("company channel and direct messages stay private to the right people", async () => {
  const co = await company();
  const outsider = await register("Otto Outsider", "en");
  const base = `/api/companies/${co.id}/chat`;

  assert.equal((await api("GET", `${base}/messages`, undefined, outsider.token)).status, 404);
  assert.equal((await api("POST", `${base}/messages`, { content: "hi" }, outsider.token)).status, 404);
  assert.equal((await api("POST", `${base}/messages`, { content: "   " }, co.worker.token)).body?.error, "invalid_message");
  assert.equal((await api("POST", `${base}/messages`, { content: "x".repeat(2001) }, co.worker.token)).status, 400);

  const first = await api("POST", `${base}/messages`, { content: "Hello team" }, co.worker.token);
  assert.equal(first.status, 201);
  const firstMsg = first.body?.message as Record<string, unknown>;
  assert.equal(firstMsg.content, "Hello team");
  assert.equal((firstMsg.sender as Record<string, unknown>).display_name, "Wes Worker");

  const general = await api("GET", `${base}/messages`, undefined, co.owner.token);
  assert.equal(general.status, 200);
  assert.deepEqual((general.body?.messages as Record<string, unknown>[]).map((m) => m.content), ["Hello team"]);

  // Direct message from the worker to the owner.
  const dm = await api("POST", `${base}/messages`, { content: "Private question", with: co.owner.id }, co.worker.token);
  assert.equal(dm.status, 201);
  const ownerSide = await api("GET", `${base}/messages?with=${co.worker.id}`, undefined, co.owner.token);
  assert.deepEqual((ownerSide.body?.messages as Record<string, unknown>[]).map((m) => m.content), ["Private question"]);
  // The manager's DM with the owner is a different conversation.
  const managerSide = await api("GET", `${base}/messages?with=${co.owner.id}`, undefined, co.manager.token);
  assert.deepEqual(managerSide.body?.messages, []);
  // The general channel does not show DMs.
  const generalAgain = await api("GET", `${base}/messages`, undefined, co.manager.token);
  assert.equal((generalAgain.body?.messages as unknown[]).length, 1);
  // DMs only go to members, and not to yourself.
  assert.equal((await api("POST", `${base}/messages`, { content: "x", with: outsider.id }, co.worker.token)).status, 404);
  assert.equal((await api("POST", `${base}/messages`, { content: "x", with: co.worker.id }, co.worker.token)).status, 400);

  // Polling with ?after returns only newer messages.
  const after = Number(firstMsg.created_at);
  await api("POST", `${base}/messages`, { content: "Second" }, co.manager.token);
  const newer = await api("GET", `${base}/messages?after=${after}`, undefined, co.worker.token);
  assert.deepEqual((newer.body?.messages as Record<string, unknown>[]).map((m) => m.content), ["Second"]);

  // Overview lists the general channel and the worker's own DM, not other people's.
  const overview = await api("GET", base, undefined, co.manager.token);
  const keys = (overview.body?.conversations as Record<string, unknown>[]).map((c) => c.key).sort();
  assert.deepEqual(keys, ["general"]);
  const ownerOverview = await api("GET", base, undefined, co.owner.token);
  const ownerKeys = (ownerOverview.body?.conversations as Record<string, unknown>[]).map((c) => c.key).sort();
  assert.deepEqual(ownerKeys, ["general", co.worker.id].sort());
});

test("custom roles grant permissions, and nobody can grant more than they have", async () => {
  const co = await company();
  const base = `/api/companies/${co.id}`;

  // Base roles: the worker cannot see money or manage roles.
  const workerCompany = await api("GET", base, undefined, co.worker.token);
  assert.deepEqual((workerCompany.body?.company as Record<string, unknown>).permissions, []);
  assert.equal((await api("GET", `${base}/transactions`, undefined, co.worker.token)).status, 403);
  assert.equal((await api("POST", `${base}/roles`, { name: "Nope", permissions: [] }, co.worker.token)).status, 403);
  assert.equal((await api("POST", `${base}/roles`, { name: "Nope", permissions: [] }, co.manager.token)).status, 403);

  // Validation.
  assert.equal((await api("POST", `${base}/roles`, { name: "", permissions: [] }, co.owner.token)).body?.error, "invalid_role_name");
  assert.equal((await api("POST", `${base}/roles`, { name: "X", permissions: ["fly"] }, co.owner.token)).status, 400);
  assert.equal((await api("POST", `${base}/roles`, { name: "X", color: "red", permissions: [] }, co.owner.token)).status, 400);

  // "Second owner" can see money but not change it; edit_money adds view_money.
  const second = await api("POST", `${base}/roles`, { name: "Second owner", color: "#E91E63", permissions: ["view_money"] }, co.owner.token);
  assert.equal(second.status, 201);
  const secondRole = second.body?.role as Record<string, unknown>;
  assert.deepEqual(secondRole.permissions, ["view_money"]);
  assert.equal(secondRole.color, "#e91e63");
  const treasurer = await api("POST", `${base}/roles`, { name: "Treasurer", permissions: ["edit_money"] }, co.owner.token);
  assert.deepEqual((treasurer.body?.role as Record<string, unknown>).permissions, ["view_money", "edit_money"]);

  assert.equal((await api("PUT", `${base}/members/${co.worker.id}/roles`, { role_ids: [secondRole.id] }, co.owner.token)).status, 200);
  const promoted = await api("GET", base, undefined, co.worker.token);
  assert.deepEqual((promoted.body?.company as Record<string, unknown>).permissions, ["view_money"]);
  assert.ok((promoted.body?.home as Record<string, unknown>).money, "home shows money figures");
  assert.equal((await api("GET", `${base}/transactions`, undefined, co.worker.token)).status, 200);
  assert.equal((await api("GET", `${base}/analytics`, undefined, co.worker.token)).status, 200);
  const entry = { type: "income", amount: 10, entry_date: "2026-01-02", category: "sales" };
  assert.equal((await api("POST", `${base}/transactions`, entry, co.worker.token)).status, 403);

  // Members list shows custom role ids; roles list shows members.
  const members = await api("GET", `${base}/members`, undefined, co.worker.token);
  const me = (members.body?.members as Record<string, unknown>[]).find((m) => m.user_id === co.worker.id)!;
  assert.deepEqual(me.custom_role_ids, [secondRole.id]);
  const roles = await api("GET", `${base}/roles`, undefined, co.worker.token);
  assert.equal(roles.body?.can_manage, false);
  assert.deepEqual((roles.body?.roles as Record<string, unknown>[]).find((r) => r.id === secondRole.id)?.member_ids, [co.worker.id]);

  // A manager given manage_roles cannot hand out manage_roles further unless they have it... they do now,
  // but they still cannot grant a permission they lack, so give them a narrow role set first.
  const roleAdmin = await api("POST", `${base}/roles`, { name: "Role admin", permissions: ["manage_roles"] }, co.owner.token);
  const roleAdminId = String((roleAdmin.body?.role as Record<string, unknown>).id);
  await api("PUT", `${base}/members/${co.worker.id}/roles`, { role_ids: [secondRole.id, roleAdminId] }, co.owner.token);
  // Worker now has view_money + manage_roles. Granting edit_money is refused, view_money is fine.
  assert.equal((await api("POST", `${base}/roles`, { name: "Sneaky", permissions: ["edit_money"] }, co.worker.token)).status, 403);
  const viewer = await api("POST", `${base}/roles`, { name: "Viewer", permissions: ["view_money"] }, co.worker.token);
  assert.equal(viewer.status, 201);
  // Assigning the Treasurer role (edit_money) to themselves is refused.
  const treasurerId = String((treasurer.body?.role as Record<string, unknown>).id);
  assert.equal(
    (await api("PUT", `${base}/members/${co.worker.id}/roles`, { role_ids: [secondRole.id, roleAdminId, treasurerId] }, co.worker.token)).status,
    403,
  );
  // Editing or deleting the Treasurer role is refused too.
  assert.equal((await api("PATCH", `${base}/roles/${treasurerId}`, { name: "T" }, co.worker.token)).status, 403);
  assert.equal((await api("DELETE", `${base}/roles/${treasurerId}`, undefined, co.worker.token)).status, 403);
  assert.equal((await api("PUT", `${base}/members/${co.worker.id}/roles`, { role_ids: ["nope"] }, co.owner.token)).body?.error, "invalid_role");

  // The owner renames and deletes; deleting removes the grant.
  const renamed = await api("PATCH", `${base}/roles/${secondRole.id}`, { name: "Co-owner", permissions: ["view_money", "manage_tasks"] }, co.owner.token);
  assert.equal((renamed.body?.role as Record<string, unknown>).name, "Co-owner");
  assert.equal((await api("POST", `${base}/tasks`, { title: "Made by worker" }, co.worker.token)).status, 201);
  assert.equal((await api("DELETE", `${base}/roles/${secondRole.id}`, undefined, co.owner.token)).status, 204);
  const after = await api("GET", base, undefined, co.worker.token);
  assert.deepEqual((after.body?.company as Record<string, unknown>).permissions, ["manage_roles"]);
  assert.equal((await api("GET", `${base}/transactions`, undefined, co.worker.token)).status, 403);

  // Leaving the company drops custom roles; deleting the company removes roles and chat.
  assert.equal((await api("DELETE", `${base}/members/${co.worker.id}`, undefined, co.worker.token)).status, 204);
  const left = await api("GET", `${base}/roles`, undefined, co.owner.token);
  for (const role of left.body?.roles as Record<string, unknown>[]) assert.deepEqual(role.member_ids, []);
  await api("POST", `${base}/chat/messages`, { content: "bye" }, co.owner.token);
  assert.equal((await api("DELETE", base, { confirm_name: "Chat Co" }, co.owner.token)).status, 204);
});
