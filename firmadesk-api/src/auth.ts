import { base64url, sha256Hex } from "./bytes.ts";
import { fail, SESSION_MS } from "./http.ts";
import { userForKey } from "./api-keys.ts";

const BEARER = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/;

export type UserRow = {
  id: string;
  email: string;
  email_normalized: string;
  password_hash: string;
  password_salt: string;
  display_name: string;
  language: string;
  created_at: number;
};

export type Role = "owner" | "manager" | "worker";

export function publicUser(user: UserRow) {
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    language: user.language,
    created_at: user.created_at,
  };
}

export function newToken(): string {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}

export function bearerToken(request: Request): string | null {
  const match = BEARER.exec(request.headers.get("Authorization") ?? "");
  return match ? match[1]! : null;
}

export async function createSession(db: D1Database, userId: string, now = Date.now()): Promise<string> {
  const token = newToken();
  const tokenHash = await sha256Hex(token);
  await db
    .prepare("INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), userId, tokenHash, now + SESSION_MS, now)
    .run();
  return token;
}

export async function requireUser(request: Request, env: Env): Promise<UserRow> {
  const token = bearerToken(request);
  if (!token) fail(401, "unauthorized");
  // API keys for agents ("fdk_…"): which routes they may reach is checked in apiKeyGate.
  if (token.startsWith("fdk_")) {
    const userId = await userForKey(env, token);
    if (!userId) fail(401, "unauthorized");
    const keyUser = await env.DB.prepare(
      "SELECT id, email, email_normalized, password_hash, password_salt, display_name, language, created_at FROM users WHERE id = ?",
    ).bind(userId).first<UserRow>();
    if (!keyUser) fail(401, "unauthorized");
    return keyUser;
  }
  const tokenHash = await sha256Hex(token);
  const session = await env.DB.prepare("SELECT id, user_id, expires_at FROM sessions WHERE token_hash = ?")
    .bind(tokenHash)
    .first<{ id: string; user_id: string; expires_at: number }>();
  if (!session) fail(401, "unauthorized");
  if (session.expires_at <= Date.now()) {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(session.id).run();
    fail(401, "unauthorized");
  }
  const user = await env.DB.prepare(
    "SELECT id, email, email_normalized, password_hash, password_salt, display_name, language, created_at FROM users WHERE id = ?",
  )
    .bind(session.user_id)
    .first<UserRow>();
  if (!user) fail(401, "unauthorized");
  return user;
}
