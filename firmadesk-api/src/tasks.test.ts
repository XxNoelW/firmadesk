import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const execFileAsync = promisify(execFile);
const PORT = 8795;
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
  persist = await mkdtemp(path.join(tmpdir(), "firmadesk-tasks-"));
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
      "9243",
      "--persist-to",
      persist,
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

type ApiResult = { status: number; body: Record<string, unknown> | null };

async function api(method: string, pathname: string, body?: unknown, token?: string): Promise<ApiResult> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: string | undefined;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(`${BASE}${pathname}`, { method, headers, body: payload });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

function budapestToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function addDays(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  const utc = new Date(Date.UTC(year!, month! - 1, day!));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

async function register(label: string): Promise<{ token: string; id: string }> {
  const res = await api("POST", "/api/register", {
    email: `${label}-${Math.random().toString(16).slice(2)}@example.com`,
    password: "correct horse",
    display_name: label,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const user = res.body?.user as Record<string, unknown>;
  return { token: String(res.body?.token), id: String(user.id) };
}

test("task permissions, dates, completed_at, order, and former members", async () => {
  const owner = await register("Ada");
  const manager = await register("Bela");
  const worker = await register("Cili");
  const created = await api("POST", "/api/companies", { name: "Műhely" }, owner.token);
  const companyId = String((created.body?.company as Record<string, unknown>).id);
  const code = String((created.body?.join_code as Record<string, unknown>).code);
  await api("POST", "/api/joins", { code }, manager.token);
  await api("POST", "/api/joins", { code }, worker.token);
  await api("PATCH", `/api/companies/${companyId}/members/${manager.id}`, { role: "manager" }, owner.token);

  const today = budapestToday();
  const denied = await api("POST", `/api/companies/${companyId}/tasks`, { title: "Nem szabad" }, worker.token);
  assert.equal(denied.status, 403);
  assert.equal(denied.body?.error, "forbidden");

  const stranger = await register("Dora");
  const hidden = await api("GET", `/api/companies/${companyId}/tasks`, undefined, stranger.token);
  assert.equal(hidden.status, 404);

  const badAssignee = await api(
    "POST",
    `/api/companies/${companyId}/tasks`,
    { title: "Rossz", assignee_id: stranger.id },
    owner.token,
  );
  assert.equal(badAssignee.status, 400);
  assert.equal(badAssignee.body?.error, "invalid_assignee");

  const future = await api(
    "POST",
    `/api/companies/${companyId}/tasks`,
    { title: "Túl messze", due_date: addDays(today, 2) },
    owner.token,
  );
  assert.equal(future.status, 400);
  assert.equal(future.body?.error, "invalid_date");

  const soon = addDays(today, 1);
  const mine = await api(
    "POST",
    `/api/companies/${companyId}/tasks`,
    { title: "  Saját feladat  ", description: "", assignee_id: owner.id, due_date: soon },
    owner.token,
  );
  assert.equal(mine.status, 201, JSON.stringify(mine.body));
  const mineTask = mine.body?.task as Record<string, unknown>;
  assert.equal(mineTask.title, "Saját feladat");
  assert.equal(mineTask.description, "");
  assert.equal(mineTask.status, "todo");
  assert.equal(mineTask.completed_at, null);
  assert.equal((mineTask.assignee as Record<string, unknown>).display_name, "Ada");

  const workerTask = await api(
    "POST",
    `/api/companies/${companyId}/tasks`,
    { title: "Cili dolga", assignee_id: worker.id, due_date: today, status: "in_progress" },
    manager.token,
  );
  assert.equal(workerTask.status, 201);
  const workerId = String((workerTask.body?.task as Record<string, unknown>).id);

  const unassigned = await api(
    "POST",
    `/api/companies/${companyId}/tasks`,
    { title: "Senkié", description: "szabad" },
    owner.token,
  );
  assert.equal(unassigned.status, 201);
  assert.equal((unassigned.body?.task as Record<string, unknown>).assignee, null);
  const unassignedId = String((unassigned.body?.task as Record<string, unknown>).id);

  const late = await api(
    "POST",
    `/api/companies/${companyId}/tasks`,
    { title: "Kész már", assignee_id: owner.id, status: "done", due_date: "2020-01-15" },
    owner.token,
  );
  assert.equal(late.status, 201);
  const doneTask = late.body?.task as Record<string, unknown>;
  assert.equal(typeof doneTask.completed_at, "number");

  const listed = await api("GET", `/api/companies/${companyId}/tasks`, undefined, worker.token);
  assert.equal(listed.status, 200);
  const titles = ((listed.body?.tasks as Record<string, unknown>[]) ?? []).map((task) => task.title);
  assert.deepEqual(titles, ["Cili dolga", "Saját feladat", "Senkié", "Kész már"]);

  const mineOnly = await api("GET", `/api/companies/${companyId}/tasks?assignee=me&status=in_progress`, undefined, worker.token);
  assert.equal((mineOnly.body?.tasks as unknown[]).length, 1);

  const titleEdit = await api("PATCH", `/api/companies/${companyId}/tasks/${workerId}`, { title: "Más cím" }, worker.token);
  assert.equal(titleEdit.status, 403);
  const otherStatus = await api(
    "PATCH",
    `/api/companies/${companyId}/tasks/${unassignedId}`,
    { status: "done" },
    worker.token,
  );
  assert.equal(otherStatus.status, 403);
  const moved = await api("PATCH", `/api/companies/${companyId}/tasks/${workerId}`, { status: "done" }, worker.token);
  assert.equal(moved.status, 200);
  const movedTask = moved.body?.task as Record<string, unknown>;
  assert.equal(movedTask.status, "done");
  assert.equal(typeof movedTask.completed_at, "number");
  const reopened = await api(
    "PATCH",
    `/api/companies/${companyId}/tasks/${workerId}`,
    { status: "todo" },
    worker.token,
  );
  assert.equal(reopened.status, 200);
  assert.equal((reopened.body?.task as Record<string, unknown>).completed_at, null);
  assert.equal((reopened.body?.task as Record<string, unknown>).status, "todo");

  const cleared = await api(
    "PATCH",
    `/api/companies/${companyId}/tasks/${String(mineTask.id)}`,
    { due_date: null, assignee_id: null },
    owner.token,
  );
  assert.equal(cleared.status, 200);
  assert.equal((cleared.body?.task as Record<string, unknown>).due_date, null);
  assert.equal((cleared.body?.task as Record<string, unknown>).assignee, null);

  const workerDelete = await api("DELETE", `/api/companies/${companyId}/tasks/${workerId}`, undefined, worker.token);
  assert.equal(workerDelete.status, 403);
  const removedMember = await api(
    "DELETE",
    `/api/companies/${companyId}/members/${worker.id}`,
    undefined,
    owner.token,
  );
  assert.equal(removedMember.status, 204);
  const afterLeave = await api("GET", `/api/companies/${companyId}/tasks`, undefined, owner.token);
  const former = ((afterLeave.body?.tasks as Record<string, unknown>[]) ?? []).find((task) => task.id === workerId);
  assert.equal((former?.assignee as Record<string, unknown>).display_name, null);
  assert.equal((former?.assignee as Record<string, unknown>).user_id, worker.id);

  for (let i = 0; i < 6; i++) {
    const extra = await api(
      "POST",
      `/api/companies/${companyId}/tasks`,
      { title: `Nyitott ${i}`, assignee_id: owner.id, due_date: i === 5 ? null : addDays("2024-06-01", i) },
      owner.token,
    );
    assert.equal(extra.status, 201, JSON.stringify(extra.body));
  }
  const home = await api("GET", `/api/companies/${companyId}`, undefined, owner.token);
  const open = (home.body?.home as Record<string, unknown>).my_open_tasks as Record<string, unknown>;
  assert.equal(open.count, 6);
  assert.equal((open.items as unknown[]).length, 5);
  const firstDue = String(((open.items as Record<string, unknown>[])[0] ?? {}).due_date);
  assert.equal(firstDue, "2024-06-01");
  const workerHome = await api("GET", `/api/companies/${companyId}`, undefined, manager.token);
  assert.equal("money" in ((workerHome.body?.home as Record<string, unknown>) ?? {}), true);

  const deleted = await api("DELETE", `/api/companies/${companyId}/tasks/${unassignedId}`, undefined, manager.token);
  assert.equal(deleted.status, 204);
  const gone = await api("GET", `/api/companies/${companyId}/tasks?assignee=me`, undefined, owner.token);
  assert.equal(((gone.body?.tasks as Record<string, unknown>[]) ?? []).some((task) => task.id === unassignedId), false);
});

test("task cap returns 409", async () => {
  const owner = await register("Cap");
  const created = await api("POST", "/api/companies", { name: "Tele" }, owner.token);
  const companyId = String((created.body?.company as Record<string, unknown>).id);
  const lines = ["BEGIN;"];
  for (let i = 0; i < 1000; i++) {
    lines.push(
      `INSERT INTO tasks (id, company_id, title, description, status, assignee_id, due_date, created_by, created_at, updated_at, completed_at) VALUES ('task-cap-${i}', '${companyId}', 'T', NULL, 'todo', NULL, NULL, '${owner.id}', ${i + 1}, ${i + 1}, NULL);`,
    );
  }
  lines.push("COMMIT;");
  const dir = path.join(persist, "v3", "d1", "miniflare-D1DatabaseObject");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"));
  const sqlFile = path.join(persist, "tasks-cap.sql");
  await writeFile(sqlFile, lines.join("\n"));
  await execFileAsync("sqlite3", [path.join(dir, files[0]!), `.read ${sqlFile}`]);
  const over = await api("POST", `/api/companies/${companyId}/tasks`, { title: "Még egy" }, owner.token);
  assert.equal(over.status, 409, JSON.stringify(over.body));
  assert.equal(over.body?.error, "task_limit");
});
