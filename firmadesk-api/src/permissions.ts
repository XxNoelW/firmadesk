import type { Role } from "./auth.ts";
import { fail } from "./http.ts";

/**
 * What a member may do. The base role (owner, manager, worker) gives a fixed
 * set; custom roles made on the Roles page add more on top.
 */
export const PERMISSIONS = [
  "view_money",
  "edit_money",
  "manage_tasks",
  "invite_people",
  "remove_members",
  "manage_roles",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const BASE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: ["view_money", "edit_money", "manage_tasks", "invite_people", "remove_members"],
  worker: [],
};

export type Access = { role: Role; permissions: Set<Permission> };

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

/** Parses the stored comma list, drops unknown names, and adds implied ones. */
export function parsePermissionList(raw: string | null | undefined): Permission[] {
  const set = new Set<Permission>();
  for (const part of (raw ?? "").split(",")) {
    const name = part.trim();
    if (isPermission(name)) set.add(name);
  }
  return normalize(set);
}

/** edit_money only makes sense together with view_money. */
export function normalize(set: Set<Permission>): Permission[] {
  if (set.has("edit_money")) set.add("view_money");
  return PERMISSIONS.filter((name) => set.has(name));
}

export function combine(role: Role, customLists: string[]): Set<Permission> {
  const set = new Set<Permission>(BASE_PERMISSIONS[role]);
  for (const raw of customLists) for (const name of parsePermissionList(raw)) set.add(name);
  return new Set(normalize(set));
}

export async function memberAccess(env: Env, companyId: string, userId: string): Promise<Access | null> {
  const row = await env.DB.prepare("SELECT role FROM memberships WHERE user_id = ? AND company_id = ?")
    .bind(userId, companyId)
    .first<{ role: Role }>();
  if (!row) return null;
  if (row.role === "owner") return { role: row.role, permissions: new Set(PERMISSIONS) };
  const custom = await env.DB.prepare(
    `SELECT r.permissions FROM member_roles mr
     JOIN company_roles r ON r.id = mr.role_id AND r.company_id = mr.company_id
     WHERE mr.company_id = ? AND mr.user_id = ?`,
  )
    .bind(companyId, userId)
    .all<{ permissions: string }>();
  return { role: row.role, permissions: combine(row.role, (custom.results ?? []).map((r) => r.permissions)) };
}

/** 404 when the user is not a member, so outsiders cannot probe company ids. */
export async function requireAccess(env: Env, companyId: string, userId: string): Promise<Access> {
  const access = await memberAccess(env, companyId, userId);
  if (!access) fail(404, "not_found");
  return access;
}

export async function requirePermission(env: Env, companyId: string, userId: string, permission: Permission): Promise<Access> {
  const access = await requireAccess(env, companyId, userId);
  if (!access.permissions.has(permission)) fail(403, "forbidden");
  return access;
}

export function permissionList(access: Access): Permission[] {
  return PERMISSIONS.filter((name) => access.permissions.has(name));
}
