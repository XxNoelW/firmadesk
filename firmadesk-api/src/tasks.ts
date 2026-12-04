import { requireUser, type Role, type UserRow } from "./auth.ts";
import { budapestParts, entryDateAllowed } from "./dates.ts";
import { empty, fail, json, readJson } from "./http.ts";

export const TASK_CAP = 1000;
const STATUSES = ["todo", "in_progress", "done"] as const;
type Status = (typeof STATUSES)[number];
const CONTROL = /[\u0000-\u001F\u007F]/;

type TaskRow = {
  id: string;
  title: string;
  description: string | null;
  status: Status;
  assignee_id: string | null;
  due_date: string | null;
  created_by: string;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
  assignee_name: string | null;
  creator_name: string | null;
  assignee_is_member: number;
  creator_is_member: number;
};

const SELECT_TASK = `
  SELECT t.id, t.title, t.description, t.status, t.assignee_id, t.due_date, t.created_by,
         t.created_at, t.updated_at, t.completed_at,
         au.display_name AS assignee_name, cu.display_name AS creator_name,
         CASE WHEN am.user_id IS NULL THEN 0 ELSE 1 END AS assignee_is_member,
         CASE WHEN cm.user_id IS NULL THEN 0 ELSE 1 END AS creator_is_member
  FROM tasks t
  LEFT JOIN users au ON au.id = t.assignee_id
  LEFT JOIN users cu ON cu.id = t.created_by
  LEFT JOIN memberships am ON am.user_id = t.assignee_id AND am.company_id = t.company_id
  LEFT JOIN memberships cm ON cm.user_id = t.created_by AND cm.company_id = t.company_id
`;

function asNumber(value: unknown): number {
  return typeof value === "number" ? value : Number(value);
}

function person(userId: string | null, displayName: string | null, stillMember: number) {
  if (!userId) return null;
  return { user_id: userId, display_name: stillMember === 1 ? displayName : null };
}

function taskJson(row: TaskRow) {
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? "",
    status: row.status,
    assignee: person(row.assignee_id, row.assignee_name, asNumber(row.assignee_is_member)),
    due_date: row.due_date,
    created_by: person(row.created_by, row.creator_name, asNumber(row.creator_is_member)),
    created_at: asNumber(row.created_at),
    updated_at: asNumber(row.updated_at),
    completed_at: row.completed_at == null ? null : asNumber(row.completed_at),
  };
}

async function requireMember(env: Env, user: UserRow, companyId: string): Promise<Role> {
  const row = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND company_id = ?")
    .bind(user.id, companyId)
    .first<{ role: Role }>();
  if (!row) fail(404, "not_found");
  return row.role;
}

async function loadOne(env: Env, companyId: string, taskId: string): Promise<TaskRow | null> {
  const row = await env.DB.prepare(`${SELECT_TASK} WHERE t.company_id = ? AND t.id = ?`)
    .bind(companyId, taskId)
    .first<TaskRow>();
  return row ?? null;
}

function parseStatus(value: unknown): Status {
  if (typeof value !== "string" || !STATUSES.includes(value as Status)) fail(400, "invalid_status");
  return value as Status;
}

function parseTitle(value: unknown): string {
  if (typeof value !== "string" || CONTROL.test(value)) fail(400, "invalid_title");
  const title = value.trim().replace(/\s+/g, " ");
  if (title.length < 1 || title.length > 120) fail(400, "invalid_title");
  return title;
}

function parseDescription(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value !== "string" || CONTROL.test(value)) fail(400, "invalid_description");
  const text = value.trim();
  if (text.length > 2000) fail(400, "invalid_description");
  return text.length === 0 ? null : text;
}

function parseDue(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || !entryDateAllowed(value, budapestParts().iso)) fail(400, "invalid_date");
  return value;
}

async function assigneeOrNull(env: Env, companyId: string, value: unknown): Promise<string | null> {
  if (value == null) return null;
  if (typeof value !== "string" || value.length === 0) fail(400, "invalid_assignee");
  const member = await env.DB.prepare("SELECT user_id FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, value)
    .first<{ user_id: string }>();
  if (!member) fail(400, "invalid_assignee");
  return value;
}

export async function myOpenTasks(env: Env, companyId: string, userId: string) {
  const countRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM tasks WHERE company_id = ? AND assignee_id = ? AND status != 'done'",
  )
    .bind(companyId, userId)
    .first<{ n: number }>();
  const rows = await env.DB.prepare(
    `${SELECT_TASK}
     WHERE t.company_id = ? AND t.assignee_id = ? AND t.status != 'done'
     ORDER BY t.due_date IS NULL, t.due_date ASC, t.created_at ASC
     LIMIT 5`,
  )
    .bind(companyId, userId)
    .all<TaskRow>();
  return { count: asNumber(countRow?.n ?? 0), items: (rows.results ?? []).map(taskJson) };
}

export async function listTasks(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireMember(env, user, companyId);
  const url = new URL(request.url);
  const statusQuery = url.searchParams.get("status");
  if (statusQuery != null && !STATUSES.includes(statusQuery as Status)) fail(400, "invalid_status");
  const assigneeQuery = url.searchParams.get("assignee");
  const assigneeId = assigneeQuery == null || assigneeQuery === "" ? null : assigneeQuery === "me" ? user.id : assigneeQuery;
  let sql = `${SELECT_TASK} WHERE t.company_id = ?`;
  const binds: string[] = [companyId];
  if (statusQuery) {
    sql += " AND t.status = ?";
    binds.push(statusQuery);
  }
  if (assigneeId) {
    sql += " AND t.assignee_id = ?";
    binds.push(assigneeId);
  }
  sql += " ORDER BY CASE WHEN t.status = 'done' THEN 1 ELSE 0 END, t.due_date IS NULL, t.due_date ASC, t.created_at ASC";
  const rows = await env.DB.prepare(sql).bind(...binds).all<TaskRow>();
  return json(200, { tasks: (rows.results ?? []).map(taskJson) });
}

export async function createTask(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const role = await requireMember(env, user, companyId);
  if (role === "worker") fail(403, "forbidden");
  const body = await readJson(request);
  const title = parseTitle(body.title);
  const description = "description" in body ? parseDescription(body.description) : null;
  const status: Status = "status" in body ? parseStatus(body.status) : "todo";
  const assignee = "assignee_id" in body ? await assigneeOrNull(env, companyId, body.assignee_id) : null;
  const due = "due_date" in body ? parseDue(body.due_date) : null;
  const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM tasks WHERE company_id = ?")
    .bind(companyId)
    .first<{ n: number }>();
  if (asNumber(existing?.n ?? 0) >= TASK_CAP) fail(409, "task_limit");
  const now = Date.now();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO tasks (
       id, company_id, title, description, status, assignee_id, due_date, created_by, created_at, updated_at, completed_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, companyId, title, description, status, assignee, due, user.id, now, now, status === "done" ? now : null)
    .run();
  const created = await loadOne(env, companyId, id);
  if (!created) fail(500, "internal_error");
  return json(201, { task: taskJson(created) });
}

export async function patchTask(request: Request, env: Env, companyId: string, taskId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const role = await requireMember(env, user, companyId);
  const current = await loadOne(env, companyId, taskId);
  if (!current) fail(404, "not_found");
  const body = await readJson(request);
  const workerFields = ["title", "description", "assignee_id", "due_date"].filter((key) => key in body);
  if (role === "worker") {
    if (current.assignee_id !== user.id) fail(403, "forbidden");
    if (workerFields.length > 0 || Object.keys(body).some((key) => key !== "status")) fail(403, "forbidden");
    if (!("status" in body)) fail(400, "invalid_field");
  } else if (!["title", "description", "status", "assignee_id", "due_date"].some((key) => key in body)) {
    fail(400, "invalid_field");
  }
  const title = "title" in body ? parseTitle(body.title) : current.title;
  const description = "description" in body ? parseDescription(body.description) : current.description;
  const status = "status" in body ? parseStatus(body.status) : current.status;
  const assignee = "assignee_id" in body ? await assigneeOrNull(env, companyId, body.assignee_id) : current.assignee_id;
  const due = "due_date" in body ? parseDue(body.due_date) : current.due_date;
  const now = Date.now();
  let completed = current.completed_at == null ? null : asNumber(current.completed_at);
  if (status === "done") {
    if (completed == null) completed = now;
  } else {
    completed = null;
  }
  await env.DB.prepare(
    `UPDATE tasks
     SET title = ?, description = ?, status = ?, assignee_id = ?, due_date = ?, updated_at = ?, completed_at = ?
     WHERE company_id = ? AND id = ?`,
  )
    .bind(title, description, status, assignee, due, now, completed, companyId, taskId)
    .run();
  const updated = await loadOne(env, companyId, taskId);
  if (!updated) fail(500, "internal_error");
  return json(200, { task: taskJson(updated) });
}

export async function deleteTask(request: Request, env: Env, companyId: string, taskId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const role = await requireMember(env, user, companyId);
  if (role === "worker") fail(403, "forbidden");
  const current = await loadOne(env, companyId, taskId);
  if (!current) fail(404, "not_found");
  await env.DB.prepare("DELETE FROM tasks WHERE company_id = ? AND id = ?").bind(companyId, taskId).run();
  return empty();
}
