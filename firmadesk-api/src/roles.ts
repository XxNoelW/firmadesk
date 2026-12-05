import { requireUser } from "./auth.ts";
import { empty, fail, json, readJson } from "./http.ts";
import {
  type Access,
  isPermission,
  normalize,
  parsePermissionList,
  type Permission,
  PERMISSIONS,
  requireAccess,
  requirePermission,
} from "./permissions.ts";

export const ROLE_CAP = 30;
const NAME_MAX = 30;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const CONTROL = /[\u0000-\u001F\u007F]/g;

type RoleRow = { id: string; name: string; color: string; permissions: string; created_at: number };

export function parseRoleName(value: unknown): string {
  if (typeof value !== "string") fail(400, "invalid_role_name");
  const name = value.replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  if (name.length < 1 || name.length > NAME_MAX) fail(400, "invalid_role_name");
  return name;
}

export function parseColor(value: unknown): string {
  if (typeof value !== "string" || !COLOR_RE.test(value)) fail(400, "invalid_field");
  return value.toLowerCase();
}

export function parsePermissions(value: unknown): Permission[] {
  if (!Array.isArray(value) || value.length > PERMISSIONS.length * 2) fail(400, "invalid_field");
  const set = new Set<Permission>();
  for (const item of value) {
    if (!isPermission(item)) fail(400, "invalid_field");
    set.add(item);
  }
  return normalize(set);
}

/** Someone who is not the owner may only hand out permissions they have themselves. */
export function canGrant(access: Access, permissions: readonly Permission[]): boolean {
  if (access.role === "owner") return true;
  return permissions.every((name) => access.permissions.has(name));
}

function roleJson(row: RoleRow, memberIds: string[]) {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    permissions: parsePermissionList(row.permissions),
    member_ids: memberIds,
    created_at: Number(row.created_at),
  };
}

async function loadRole(env: Env, companyId: string, roleId: string): Promise<RoleRow | null> {
  return env.DB.prepare("SELECT id, name, color, permissions, created_at FROM company_roles WHERE company_id = ? AND id = ?")
    .bind(companyId, roleId)
    .first<RoleRow>();
}

async function membersOf(env: Env, companyId: string, roleId: string): Promise<string[]> {
  const rows = await env.DB.prepare(
    `SELECT mr.user_id FROM member_roles mr
     JOIN memberships m ON m.user_id = mr.user_id AND m.company_id = mr.company_id
     WHERE mr.company_id = ? AND mr.role_id = ?`,
  )
    .bind(companyId, roleId)
    .all<{ user_id: string }>();
  return (rows.results ?? []).map((row) => row.user_id);
}

export async function listRoles(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const access = await requireAccess(env, companyId, user.id);
  const rows = await env.DB.prepare(
    "SELECT id, name, color, permissions, created_at FROM company_roles WHERE company_id = ? ORDER BY created_at ASC",
  )
    .bind(companyId)
    .all<RoleRow>();
  const links = await env.DB.prepare(
    `SELECT mr.role_id, mr.user_id FROM member_roles mr
     JOIN memberships m ON m.user_id = mr.user_id AND m.company_id = mr.company_id
     WHERE mr.company_id = ?`,
  )
    .bind(companyId)
    .all<{ role_id: string; user_id: string }>();
  const byRole = new Map<string, string[]>();
  for (const link of links.results ?? []) {
    const list = byRole.get(link.role_id) ?? [];
    list.push(link.user_id);
    byRole.set(link.role_id, list);
  }
  return json(200, {
    roles: (rows.results ?? []).map((row) => roleJson(row, byRole.get(row.id) ?? [])),
    all_permissions: PERMISSIONS,
    my_permissions: PERMISSIONS.filter((name) => access.permissions.has(name)),
    can_manage: access.permissions.has("manage_roles"),
  });
}

export async function createRole(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const access = await requirePermission(env, companyId, user.id, "manage_roles");
  const body = await readJson(request);
  const name = parseRoleName(body.name);
  const color = parseColor(body.color ?? "#5865f2");
  const permissions = parsePermissions(body.permissions ?? []);
  if (!canGrant(access, permissions)) fail(403, "forbidden");
  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM company_roles WHERE company_id = ?")
    .bind(companyId)
    .first<{ n: number }>();
  if (Number(count?.n ?? 0) >= ROLE_CAP) fail(409, "role_limit");
  const row: RoleRow = { id: crypto.randomUUID(), name, color, permissions: permissions.join(","), created_at: Date.now() };
  await env.DB.prepare(
    "INSERT INTO company_roles (id, company_id, name, color, permissions, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(row.id, companyId, row.name, row.color, row.permissions, row.created_at)
    .run();
  return json(201, { role: roleJson(row, []) });
}

export async function patchRole(request: Request, env: Env, companyId: string, roleId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const access = await requirePermission(env, companyId, user.id, "manage_roles");
  const existing = await loadRole(env, companyId, roleId);
  if (!existing) fail(404, "not_found");
  // Editing a role that already holds powers you lack would let you change who gets them.
  if (!canGrant(access, parsePermissionList(existing.permissions))) fail(403, "forbidden");
  const body = await readJson(request);
  const next: RoleRow = { ...existing };
  if ("name" in body) next.name = parseRoleName(body.name);
  if ("color" in body) next.color = parseColor(body.color);
  if ("permissions" in body) {
    const permissions = parsePermissions(body.permissions);
    if (!canGrant(access, permissions)) fail(403, "forbidden");
    next.permissions = permissions.join(",");
  }
  await env.DB.prepare("UPDATE company_roles SET name = ?, color = ?, permissions = ? WHERE company_id = ? AND id = ?")
    .bind(next.name, next.color, next.permissions, companyId, roleId)
    .run();
  return json(200, { role: roleJson(next, await membersOf(env, companyId, roleId)) });
}

export async function deleteRole(request: Request, env: Env, companyId: string, roleId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const access = await requirePermission(env, companyId, user.id, "manage_roles");
  const existing = await loadRole(env, companyId, roleId);
  if (!existing) fail(404, "not_found");
  if (!canGrant(access, parsePermissionList(existing.permissions))) fail(403, "forbidden");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM member_roles WHERE company_id = ? AND role_id = ?").bind(companyId, roleId),
    env.DB.prepare("DELETE FROM company_roles WHERE company_id = ? AND id = ?").bind(companyId, roleId),
  ]);
  return empty();
}

/** Replaces the custom roles of one member. Body: { role_ids: string[] }. */
export async function putMemberRoles(request: Request, env: Env, companyId: string, targetId: string): Promise<Response> {
  const user = await requireUser(request, env);
  const access = await requirePermission(env, companyId, user.id, "manage_roles");
  const target = await env.DB.prepare("SELECT role FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, targetId)
    .first<{ role: string }>();
  if (!target) fail(404, "not_found");
  const body = await readJson(request);
  if (!Array.isArray(body.role_ids) || body.role_ids.length > ROLE_CAP) fail(400, "invalid_field");
  const wanted = new Set<string>();
  for (const id of body.role_ids) {
    if (typeof id !== "string" || id.length > 64) fail(400, "invalid_field");
    wanted.add(id);
  }
  const all = await env.DB.prepare("SELECT id, name, color, permissions, created_at FROM company_roles WHERE company_id = ?")
    .bind(companyId)
    .all<RoleRow>();
  const roles = new Map((all.results ?? []).map((row) => [row.id, row]));
  for (const id of wanted) if (!roles.has(id)) fail(400, "invalid_role");
  const current = await env.DB.prepare("SELECT role_id FROM member_roles WHERE company_id = ? AND user_id = ?")
    .bind(companyId, targetId)
    .all<{ role_id: string }>();
  const had = new Set((current.results ?? []).map((row) => row.role_id));
  // Every role that is added or taken away must be one the caller could grant.
  for (const id of new Set([...wanted, ...had])) {
    if (wanted.has(id) === had.has(id)) continue;
    const role = roles.get(id);
    if (role && !canGrant(access, parsePermissionList(role.permissions))) fail(403, "forbidden");
  }
  const statements = [env.DB.prepare("DELETE FROM member_roles WHERE company_id = ? AND user_id = ?").bind(companyId, targetId)];
  for (const id of wanted) {
    statements.push(
      env.DB.prepare("INSERT INTO member_roles (company_id, user_id, role_id) VALUES (?, ?, ?)").bind(companyId, targetId, id),
    );
  }
  await env.DB.batch(statements);
  return json(200, { user_id: targetId, role_ids: [...wanted] });
}

/** Custom role ids per member, for the People page. */
export async function memberRoleIds(env: Env, companyId: string): Promise<Map<string, string[]>> {
  const rows = await env.DB.prepare("SELECT user_id, role_id FROM member_roles WHERE company_id = ?")
    .bind(companyId)
    .all<{ user_id: string; role_id: string }>();
  const map = new Map<string, string[]>();
  for (const row of rows.results ?? []) {
    const list = map.get(row.user_id) ?? [];
    list.push(row.role_id);
    map.set(row.user_id, list);
  }
  return map;
}
