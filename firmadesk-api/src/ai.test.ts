import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const execFileAsync = promisify(execFile);
const PORT = 8797;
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
  persist = await mkdtemp(path.join(tmpdir(), "firmadesk-ai-"));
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
      "9245",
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

async function register(label: string, language = "hu"): Promise<{ token: string; id: string }> {
  const res = await api("POST", "/api/register", {
    email: `${label}-${Math.random().toString(16).slice(2)}@example.com`,
    password: "correct horse",
    display_name: label,
    language,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  const user = res.body?.user as Record<string, unknown>;
  return { token: String(res.body?.token), id: String(user.id) };
}

test("advisor stays off, then replies, isolates threads, and reports caps", async () => {
  const owner = await register("AdaOwner");
  const worker = await register("CiliWorker");
  const created = await api("POST", "/api/companies", { name: "Műhely" }, owner.token);
  const companyId = String((created.body?.company as Record<string, unknown>).id);
  const code = String((created.body?.join_code as Record<string, unknown>).code);
  await api("POST", "/api/joins", { code }, worker.token);

  const hidden = await api("GET", `/api/companies/${companyId}/ai`, undefined, (await register("Dora")).token);
  assert.equal(hidden.status, 404);

  const off = await api("GET", `/api/companies/${companyId}/ai`, undefined, worker.token);
  assert.equal(off.status, 200);
  assert.equal(off.body?.enabled, false);
  assert.equal(off.body?.remaining_today, 15);
  assert.equal(off.body?.daily_cap, 15);
  assert.match(String(off.body?.disclaimer), /does not give tax/);
  const blocked = await api("POST", `/api/companies/${companyId}/ai/messages`, { content: "Szia" }, worker.token);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body?.error, "ai_disabled");
  const blockedList = await api("GET", `/api/companies/${companyId}/ai/messages`, undefined, owner.token);
  assert.equal(blockedList.status, 403);

  const workerToggle = await api("PATCH", `/api/companies/${companyId}`, { ai_enabled: true }, worker.token);
  assert.equal(workerToggle.status, 403);
  const enabled = await api("PATCH", `/api/companies/${companyId}`, { ai_enabled: true }, owner.token);
  assert.equal(enabled.status, 200);
  assert.equal((enabled.body?.company as Record<string, unknown>).ai_enabled, true);

  const refused = await api(
    "POST",
    `/api/companies/${companyId}/ai/messages`,
    { content: "Hogyan csináljuk meg az adóbevallást?" },
    owner.token,
  );
  assert.equal(refused.status, 201, JSON.stringify(refused.body));
  assert.match(String((refused.body?.message as Record<string, unknown>).content), /can’t give tax/);
  assert.equal(refused.body?.remaining_today, 14);

  const reply = await api(
    "POST",
    `/api/companies/${companyId}/ai/messages`,
    { content: "Bontsd fel a vásárt feladatokra." },
    worker.token,
  );
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  const answer = String((reply.body?.message as Record<string, unknown>).content);
  assert.match(answer, /open tasks/);
  assert.equal(answer.includes("12500"), false);
  assert.equal(reply.body?.remaining_today, 14);

  const ownerThread = await api("GET", `/api/companies/${companyId}/ai/messages`, undefined, owner.token);
  const workerThread = await api("GET", `/api/companies/${companyId}/ai/messages`, undefined, worker.token);
  const ownerText = JSON.stringify(ownerThread.body);
  const workerText = JSON.stringify(workerThread.body);
  assert.equal(ownerText.includes("adóbevallást"), true);
  assert.equal(ownerText.includes("vásárt"), false);
  assert.equal(workerText.includes("vásárt"), true);
  assert.equal(workerText.includes("adóbevallást"), false);

  const down = await api("POST", `/api/companies/${companyId}/ai/messages`, { content: "__provider_down__" }, owner.token);
  assert.equal(down.status, 503);
  assert.equal(down.body?.error, "ai_unavailable");
  const still = await api("GET", `/api/companies/${companyId}/ai`, undefined, owner.token);
  assert.equal(still.body?.remaining_today, 14);

  const removed = await api("DELETE", `/api/companies/${companyId}/ai/messages`, undefined, owner.token);
  assert.equal(removed.status, 204);
  const emptyThread = await api("GET", `/api/companies/${companyId}/ai/messages`, undefined, owner.token);
  assert.deepEqual(emptyThread.body?.messages, []);
  const workerStill = await api("GET", `/api/companies/${companyId}/ai/messages`, undefined, worker.token);
  assert.equal((workerStill.body?.messages as unknown[]).length, 2);

  const offAgain = await api("PATCH", `/api/companies/${companyId}`, { ai_enabled: false }, owner.token);
  assert.equal(offAgain.status, 200);
  const afterOff = await api("POST", `/api/companies/${companyId}/ai/messages`, { content: "Még egy" }, worker.token);
  assert.equal(afterOff.status, 403);
  assert.equal(afterOff.body?.error, "ai_disabled");
});

test("advisor caps and the provider failure do not require a live model", async () => {
  const owner = await register("CapOwner");
  const created = await api("POST", "/api/companies", { name: "Tele" }, owner.token);
  const companyId = String((created.body?.company as Record<string, unknown>).id);
  await api("PATCH", `/api/companies/${companyId}`, { ai_enabled: true }, owner.token);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const { readdir } = await import("node:fs/promises");
  const dir = path.join(persist, "v3", "d1", "miniflare-D1DatabaseObject");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"));
  const db = path.join(dir, files[0]!);
  await execFileAsync("sqlite3", [
    db,
    `INSERT INTO ai_usage (user_id, company_id, day, message_count) VALUES ('${owner.id}', '${companyId}', '${day}', 15);`,
  ]);
  const capped = await api("POST", `/api/companies/${companyId}/ai/messages`, { content: "Még egy" }, owner.token);
  assert.equal(capped.status, 429);
  assert.equal(capped.body?.error, "ai_cap_reached");

  const other = await register("Other");
  const second = await api("POST", "/api/companies", { name: "Másik" }, other.token);
  const otherId = String((second.body?.company as Record<string, unknown>).id);
  await api("PATCH", `/api/companies/${otherId}`, { ai_enabled: true }, other.token);
  await execFileAsync("sqlite3", [
    db,
    `INSERT INTO ai_usage (user_id, company_id, day, message_count) VALUES ('${other.id}', '${otherId}', '${day}', 50);`,
  ]);
  const companyCap = await api("POST", `/api/companies/${otherId}/ai/messages`, { content: "Helló" }, other.token);
  assert.equal(companyCap.status, 429);
  assert.equal(companyCap.body?.error, "ai_cap_reached");
});
