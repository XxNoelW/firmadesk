import { requirePermission } from "./permissions.ts";
import { requireUser, type Role, type UserRow } from "./auth.ts";
import {
  CATEGORIES,
  computeAnalytics,
  customRangeError,
  type Category,
  type LedgerRow,
  type RangeName,
  type TxType,
} from "./analytics.ts";
import { budapestParts, entryDateAllowed, isRealDate } from "./dates.ts";
import { empty, fail, json, readJson } from "./http.ts";

export const TX_CAP = 5000;

type DbTx = {
  id: string;
  type: TxType;
  amount: number;
  currency: string;
  entry_date: string;
  category: string;
  note: string | null;
  created_by: string;
  created_at: number;
  updated_by: string | null;
  updated_at: number | null;
  creator_name: string | null;
  creator_is_member: number;
  updater_name: string | null;
  updater_is_member: number;
};

const SELECT_TX = `
  SELECT t.id, t.type, t.amount, t.currency, t.entry_date, t.category, t.note,
         t.created_by, t.created_at, t.updated_by, t.updated_at,
         cu.display_name AS creator_name,
         CASE WHEN cm.user_id IS NULL THEN 0 ELSE 1 END AS creator_is_member,
         uu.display_name AS updater_name,
         CASE WHEN t.updated_by IS NULL THEN 0 WHEN um.user_id IS NULL THEN 0 ELSE 1 END AS updater_is_member
  FROM transactions t
  LEFT JOIN users cu ON cu.id = t.created_by
  LEFT JOIN memberships cm ON cm.user_id = t.created_by AND cm.company_id = t.company_id
  LEFT JOIN users uu ON uu.id = t.updated_by
  LEFT JOIN memberships um ON um.user_id = t.updated_by AND um.company_id = t.company_id
`;

function asNumber(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

function person(id: string | null, name: string | null, member: number) {
  if (!id) return null;
  return { user_id: id, display_name: member === 1 ? name : null };
}

export function toLedgerRow(row: DbTx): LedgerRow {
  return {
    id: row.id,
    type: row.type,
    amount: asNumber(row.amount),
    currency: "USD",
    entry_date: row.entry_date,
    category: row.category,
    note: row.note,
    created_by: person(row.created_by, row.creator_name, asNumber(row.creator_is_member))!,
    created_at: asNumber(row.created_at),
    updated_by: person(row.updated_by, row.updater_name, asNumber(row.updater_is_member)),
    updated_at: row.updated_at == null ? null : asNumber(row.updated_at),
  };
}

/** view_money to read the ledger and analytics; edit_money to change entries. */
async function requireMoney(env: Env, user: UserRow, companyId: string, permission: "view_money" | "edit_money" = "view_money") {
  return requirePermission(env, companyId, user.id, permission);
}

function rejectForeignCurrency(body: Record<string, unknown>) {
  if ("currency" in body && body.currency !== "USD") fail(400, "invalid_field");
}

function parseType(value: unknown): TxType {
  if (value !== "income" && value !== "expense") fail(400, "invalid_type");
  return value;
}

function parseCategory(value: unknown): Category {
  if (typeof value !== "string" || !CATEGORIES.includes(value as Category)) fail(400, "invalid_category");
  return value as Category;
}

function parseAmount(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 1_000_000_000) {
    fail(400, "invalid_amount");
  }
  return value;
}

function parseEntryDate(value: unknown): string {
  if (typeof value !== "string" || !entryDateAllowed(value, budapestParts().iso)) fail(400, "invalid_date");
  return value;
}

function parseNote(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > 500) fail(400, "invalid_note");
  const trimmed = value.trim();
  return trimmed.length === 0 ? null : trimmed;
}

async function loadAll(env: Env, companyId: string): Promise<LedgerRow[]> {
  const rows = await env.DB.prepare(`${SELECT_TX} WHERE t.company_id = ?`).bind(companyId).all<DbTx>();
  return (rows.results ?? []).map(toLedgerRow);
}

async function loadOne(env: Env, companyId: string, txId: string): Promise<LedgerRow | null> {
  const row = await env.DB.prepare(`${SELECT_TX} WHERE t.company_id = ? AND t.id = ?`)
    .bind(companyId, txId)
    .first<DbTx>();
  return row ? toLedgerRow(row) : null;
}

export async function attachHomeMoney(env: Env, companyId: string, home: Record<string, unknown>) {
  const rows = await loadAll(env, companyId);
  const report = computeAnalytics(rows, new Date(), "this_month");
  home.money = {
    this_month_income: report.comparison.this_month.income,
    this_month_expense: report.comparison.this_month.expense,
    this_month_net: report.comparison.this_month.net,
    cash_position: report.cash_position,
  };
}

function queryInt(value: string | null, fallback: number): number {
  if (value == null || value === "") return fallback;
  if (!/^\d+$/.test(value)) fail(400, "invalid_field");
  return Number(value);
}

export async function listTransactions(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMoney(env, user, companyId);
  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const category = url.searchParams.get("category");
  const type = url.searchParams.get("type");
  if (from && !isRealDate(from)) fail(400, "invalid_date");
  if (to && !isRealDate(to)) fail(400, "invalid_date");
  if (from && to && from > to) fail(400, "invalid_date");
  if (category) parseCategory(category);
  if (type) parseType(type);
  let limit = queryInt(url.searchParams.get("limit"), 50);
  const offset = queryInt(url.searchParams.get("offset"), 0);
  if (limit < 1) fail(400, "invalid_field");
  if (limit > 100) limit = 100;
  const filters = ["t.company_id = ?"];
  const binds: Array<string | number> = [companyId];
  if (from) {
    filters.push("t.entry_date >= ?");
    binds.push(from);
  }
  if (to) {
    filters.push("t.entry_date <= ?");
    binds.push(to);
  }
  if (category) {
    filters.push("t.category = ?");
    binds.push(category);
  }
  if (type) {
    filters.push("t.type = ?");
    binds.push(type);
  }
  const where = filters.join(" AND ");
  const totalRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM transactions t WHERE ${where}`)
    .bind(...binds)
    .first<{ n: number }>();
  const rows = await env.DB.prepare(
    `${SELECT_TX} WHERE ${where} ORDER BY t.entry_date DESC, t.created_at DESC LIMIT ? OFFSET ?`,
  )
    .bind(...binds, limit, offset)
    .all<DbTx>();
  return json(200, {
    transactions: (rows.results ?? []).map(toLedgerRow),
    total: asNumber(totalRow?.n ?? 0),
  });
}

export async function createTransaction(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMoney(env, user, companyId, "edit_money");
  const body = await readJson(request);
  rejectForeignCurrency(body);
  const type = parseType(body.type);
  const amount = parseAmount(body.amount);
  const entryDate = parseEntryDate(body.entry_date);
  const category = parseCategory(body.category);
  const note = "note" in body ? parseNote(body.note) : null;
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM transactions WHERE company_id = ?")
    .bind(companyId)
    .first<{ n: number }>();
  if (asNumber(count?.n ?? 0) >= TX_CAP) fail(409, "transaction_limit");
  const id = crypto.randomUUID();
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO transactions (
       id, company_id, type, amount, currency, entry_date, category, note, created_by, created_at, updated_by, updated_at
     ) VALUES (?, ?, ?, ?, 'HUF', ?, ?, ?, ?, ?, NULL, NULL)`,
    // The column's CHECK constraint only allows 'HUF' (0001_init.sql). It is a fixed storage tag;
    // amounts are whole US dollars and the API reports "USD".
  )
    .bind(id, companyId, type, amount, entryDate, category, note, user.id, now)
    .run();
  const transaction = await loadOne(env, companyId, id);
  if (!transaction) fail(500, "internal_error");
  await env.DB.prepare(
    `INSERT INTO transaction_audit (id, transaction_id, company_id, action, actor_id, at, snapshot)
     VALUES (?, ?, ?, 'create', ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), id, companyId, user.id, now, JSON.stringify(transaction))
    .run();
  return json(201, { transaction });
}

export async function getTransaction(request: Request, env: Env, companyId: string, txId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMoney(env, user, companyId);
  const transaction = await loadOne(env, companyId, txId);
  if (!transaction) fail(404, "not_found");
  return json(200, { transaction });
}

export async function patchTransaction(request: Request, env: Env, companyId: string, txId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMoney(env, user, companyId, "edit_money");
  const existing = await loadOne(env, companyId, txId);
  if (!existing) fail(404, "not_found");
  const body = await readJson(request);
  rejectForeignCurrency(body);
  const keys = ["type", "amount", "entry_date", "category", "note"].filter((key) => key in body);
  if (keys.length === 0) fail(400, "invalid_field");
  const next = {
    type: "type" in body ? parseType(body.type) : existing.type,
    amount: "amount" in body ? parseAmount(body.amount) : existing.amount,
    entry_date: "entry_date" in body ? parseEntryDate(body.entry_date) : existing.entry_date,
    category: "category" in body ? parseCategory(body.category) : existing.category,
    note: "note" in body ? parseNote(body.note) : existing.note,
  };
  const now = Date.now();
  await env.DB.prepare(
    `UPDATE transactions
     SET type = ?, amount = ?, entry_date = ?, category = ?, note = ?, updated_by = ?, updated_at = ?
     WHERE id = ? AND company_id = ?`,
  )
    .bind(next.type, next.amount, next.entry_date, next.category, next.note, user.id, now, txId, companyId)
    .run();
  const transaction = await loadOne(env, companyId, txId);
  if (!transaction) fail(500, "internal_error");
  await env.DB.prepare(
    `INSERT INTO transaction_audit (id, transaction_id, company_id, action, actor_id, at, snapshot)
     VALUES (?, ?, ?, 'update', ?, ?, ?)`,
  )
    .bind(crypto.randomUUID(), txId, companyId, user.id, now, JSON.stringify(transaction))
    .run();
  return json(200, { transaction });
}

export async function deleteTransaction(request: Request, env: Env, companyId: string, txId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMoney(env, user, companyId, "edit_money");
  const existing = await loadOne(env, companyId, txId);
  if (!existing) fail(404, "not_found");
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO transaction_audit (id, transaction_id, company_id, action, actor_id, at, snapshot)
       VALUES (?, ?, ?, 'delete', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), txId, companyId, user.id, now, JSON.stringify(existing)),
    env.DB.prepare("DELETE FROM transactions WHERE id = ? AND company_id = ?").bind(txId, companyId),
  ]);
  return empty();
}

export async function getAnalytics(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMoney(env, user, companyId);
  const url = new URL(request.url);
  const range = (url.searchParams.get("range") || "this_month") as RangeName;
  if (!["this_month", "last_month", "this_year", "all", "custom"].includes(range)) fail(400, "invalid_field");
  let custom: { from: string; to: string } | undefined;
  if (range === "custom") {
    const from = url.searchParams.get("from") || "";
    const to = url.searchParams.get("to") || "";
    const problem = customRangeError(from, to);
    if (problem) fail(400, "invalid_date");
    custom = { from, to };
  }
  const rows = await loadAll(env, companyId);
  return json(200, computeAnalytics(rows, new Date(), range, custom));
}

