import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

const execFileAsync = promisify(execFile);
const PORT = 8793;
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
  persist = await mkdtemp(path.join(tmpdir(), "firmadesk-money-"));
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
      "9241",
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

async function dbFile(): Promise<string> {
  const dir = path.join(persist, "v3", "d1", "miniflare-D1DatabaseObject");
  const files = (await readdir(dir)).filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"));
  if (!files[0]) throw new Error("local D1 file missing");
  return path.join(dir, files[0]);
}

async function sql(query: string): Promise<string> {
  const file = await dbFile();
  const { stdout } = await execFileAsync("sqlite3", [file, query]);
  return stdout.trim();
}

test("ledger permissions, pagination, analytics ranges, dates, and audit", async () => {
  const owner = await register("Ada");
  const manager = await register("Bela");
  const worker = await register("Cili");
  const created = await api("POST", "/api/companies", { name: "Büfé" }, owner.token);
  const companyId = String((created.body?.company as Record<string, unknown>).id);
  await api("POST", "/api/joins", { code: (created.body?.join_code as Record<string, unknown>).code }, manager.token);
  await api("POST", "/api/joins", { code: (created.body?.join_code as Record<string, unknown>).code }, worker.token);
  await api("PATCH", `/api/companies/${companyId}/members/${manager.id}`, { role: "manager" }, owner.token);

  const today = budapestToday();
  const denied = await api("GET", `/api/companies/${companyId}/transactions`, undefined, worker.token);
  assert.equal(denied.status, 403);
  assert.equal(denied.body?.error, "forbidden");
  const deniedPost = await api(
    "POST",
    `/api/companies/${companyId}/transactions`,
    { type: "income", amount: 100, entry_date: today, category: "sales" },
    worker.token,
  );
  assert.equal(deniedPost.status, 403);
  const deniedAnalytics = await api("GET", `/api/companies/${companyId}/analytics`, undefined, worker.token);
  assert.equal(deniedAnalytics.status, 403);

  for (const bad of [
    { amount: 0, error: "invalid_amount" },
    { amount: -5, error: "invalid_amount" },
    { amount: 1.5, error: "invalid_amount" },
    { amount: 1_000_000_001, error: "invalid_amount" },
    { amount: "100", error: "invalid_amount" },
    { type: "refund", amount: 10, error: "invalid_type" },
    { amount: 10, category: "rent", error: "invalid_category" },
    { amount: 10, entry_date: addDays(today, 2), error: "invalid_date" },
    { amount: 10, note: "x".repeat(501), error: "invalid_note" },
    { amount: 10, currency: "EUR", error: "invalid_field" },
  ]) {
    const res = await api(
      "POST",
      `/api/companies/${companyId}/transactions`,
      {
        type: bad.type ?? "expense",
        amount: bad.amount ?? 10,
        entry_date: bad.entry_date ?? today,
        category: bad.category ?? "materials",
        note: bad.note,
        currency: bad.currency,
      },
      owner.token,
    );
    assert.equal(res.status, 400, JSON.stringify({ bad, body: res.body }));
    assert.equal(res.body?.error, bad.error);
  }

  const tomorrow = await api(
    "POST",
    `/api/companies/${companyId}/transactions`,
    { type: "income", amount: 100, entry_date: addDays(today, 1), category: "sales", note: "holnap" },
    manager.token,
  );
  assert.equal(tomorrow.status, 201, JSON.stringify(tomorrow.body));
  await api(
    "DELETE",
    `/api/companies/${companyId}/transactions/${String((tomorrow.body?.transaction as Record<string, unknown>).id)}`,
    undefined,
    owner.token,
  );

  const first = await api(
    "POST",
    `/api/companies/${companyId}/transactions`,
    { type: "income", amount: 80000, entry_date: today, category: "sales", note: "stand" },
    owner.token,
  );
  assert.equal(first.status, 201);
  const createdTx = first.body?.transaction as Record<string, unknown>;
  assert.equal(createdTx.amount, 80000);
  assert.equal(createdTx.currency, "USD");
  const txId = String(createdTx.id);

  const edited = await api(
    "PATCH",
    `/api/companies/${companyId}/transactions/${txId}`,
    { amount: 12500, note: "" },
    manager.token,
  );
  assert.equal(edited.status, 200);
  const editedTx = edited.body?.transaction as Record<string, unknown>;
  assert.equal(editedTx.amount, 12500);
  assert.equal(editedTx.note, null);
  assert.equal((editedTx.updated_by as Record<string, unknown>).user_id, manager.id);

  await api(
    "POST",
    `/api/companies/${companyId}/transactions`,
    { type: "expense", amount: 4000, entry_date: today, category: "materials" },
    owner.token,
  );
  await api(
    "POST",
    `/api/companies/${companyId}/transactions`,
    { type: "expense", amount: 500, entry_date: "2020-01-15", category: "travel" },
    owner.token,
  );

  const page = await api("GET", `/api/companies/${companyId}/transactions?limit=2&offset=0`, undefined, owner.token);
  assert.equal(page.status, 200);
  assert.equal(page.body?.total, 3);
  assert.equal((page.body?.transactions as unknown[]).length, 2);
  const older = await api(
    "GET",
    `/api/companies/${companyId}/transactions?from=2020-01-01&to=2020-12-31`,
    undefined,
    manager.token,
  );
  assert.equal(older.body?.total, 1);

  const month = await api("GET", `/api/companies/${companyId}/analytics?range=this_month`, undefined, owner.token);
  assert.equal(month.status, 200);
  const report = month.body as Record<string, unknown>;
  assert.equal(report.income, 12500);
  assert.equal(report.expense, 4000);
  assert.equal(report.net, 8500);
  assert.equal(report.cash_position, 8000);
  assert.equal(report.disclaimer, "manual_entries_only");
  assert.equal((report.categories as Record<string, unknown>[])[0]?.category, "sales");
  assert.equal((report.monthly as unknown[]).length, 12);
  assert.equal((report.recent as unknown[]).length, 3);
  const year = await api("GET", `/api/companies/${companyId}/analytics?range=this_year`, undefined, manager.token);
  assert.equal((year.body as Record<string, unknown>).cash_position, 8000);
  const all = await api("GET", `/api/companies/${companyId}/analytics?range=all`, undefined, owner.token);
  assert.equal((all.body as Record<string, unknown>).income, 12500);
  assert.equal((all.body as Record<string, unknown>).expense, 4500);
  const custom = await api(
    "GET",
    `/api/companies/${companyId}/analytics?range=custom&from=2020-01-01&to=2020-01-31`,
    undefined,
    owner.token,
  );
  assert.equal((custom.body as Record<string, unknown>).net, -500);
  assert.equal((custom.body as Record<string, unknown>).cash_position, 8000);
  const tooWide = await api(
    "GET",
    `/api/companies/${companyId}/analytics?range=custom&from=2000-01-01&to=2026-01-02`,
    undefined,
    owner.token,
  );
  assert.equal(tooWide.status, 400);
  assert.equal(tooWide.body?.error, "invalid_date");

  const home = await api("GET", `/api/companies/${companyId}`, undefined, owner.token);
  const money = (home.body?.home as Record<string, unknown>).money as Record<string, unknown>;
  assert.equal(money.this_month_net, 8500);
  assert.equal(money.cash_position, 8000);
  const workerHome = await api("GET", `/api/companies/${companyId}`, undefined, worker.token);
  const workerHomeBody = workerHome.body?.home as Record<string, unknown>;
  assert.equal("money" in workerHomeBody, false);
  assert.equal(JSON.stringify(workerHome.body).includes("8000"), false);
  assert.equal(JSON.stringify(workerHome.body).includes("12500"), false);

  const removed = await api("DELETE", `/api/companies/${companyId}/transactions/${txId}`, undefined, owner.token);
  assert.equal(removed.status, 204);
  const after = await api("GET", `/api/companies/${companyId}/analytics?range=all`, undefined, owner.token);
  assert.equal((after.body as Record<string, unknown>).income, 0);

  const actions = await sql(
    `SELECT group_concat(action, ',') FROM transaction_audit WHERE company_id = '${companyId}' AND transaction_id = '${txId}';`,
  );
  assert.match(actions, /create/);
  assert.match(actions, /update/);
  assert.match(actions, /delete/);
});

test("transaction cap returns 409", async () => {
  const owner = await register("Cap");
  const created = await api("POST", "/api/companies", { name: "Tele" }, owner.token);
  const companyId = String((created.body?.company as Record<string, unknown>).id);
  const userId = owner.id;
  const lines = ["BEGIN;"];
  for (let i = 0; i < 5000; i++) {
    lines.push(
      `INSERT INTO transactions (id, company_id, type, amount, currency, entry_date, category, note, created_by, created_at) VALUES ('cap-${i}', '${companyId}', 'expense', 1, 'HUF', '2024-01-01', 'other', NULL, '${userId}', ${i + 1});`,
    );
  }
  lines.push("COMMIT;");
  const file = await dbFile();
  const sqlFile = path.join(persist, "cap.sql");
  await writeFile(sqlFile, lines.join("\n"));
  await execFileAsync("sqlite3", [file, `.read ${sqlFile}`]);
  const over = await api(
    "POST",
    `/api/companies/${companyId}/transactions`,
    { type: "income", amount: 10, entry_date: budapestToday(), category: "sales" },
    owner.token,
  );
  assert.equal(over.status, 409, JSON.stringify(over.body));
  assert.equal(over.body?.error, "transaction_limit");
});
