import { requireUser } from "./auth.ts";
import { fail, json, readJson } from "./http.ts";
import { requireAccess } from "./permissions.ts";
import { clientIp, rateLimit } from "./rate-limit.ts";

/**
 * Team chat: one company channel ("general") plus direct messages between
 * two members. The page polls for new messages; there are no websockets.
 */

export const MESSAGE_MAX = 2000;
export const PAGE_SIZE = 100;
export const COMPANY_MESSAGE_CAP = 20000;
/** Messages per user per 15 minutes. */
export const CHAT_RATE = 150;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function dmChannel(a: string, b: string): string {
  return a < b ? `dm:${a}:${b}` : `dm:${b}:${a}`;
}

export function parseMessage(value: unknown): string {
  if (typeof value !== "string") fail(400, "invalid_message");
  const text = value.replace(CONTROL, "").replace(/\r\n?/g, "\n").trim();
  if (text.length < 1 || text.length > MESSAGE_MAX) fail(400, "invalid_message");
  return text;
}

/** Works out the channel from ?with=<user id>; no value means the company channel. */
async function resolveChannel(env: Env, companyId: string, userId: string, withId: string | null): Promise<string> {
  if (!withId) return "general";
  if (withId === userId || withId.length > 64) fail(400, "invalid_field");
  const other = await env.DB.prepare("SELECT 1 AS ok FROM memberships WHERE company_id = ? AND user_id = ?")
    .bind(companyId, withId)
    .first<{ ok: number }>();
  if (!other) fail(404, "not_found");
  return dmChannel(userId, withId);
}

type MessageRow = { id: string; sender_id: string; content: string; created_at: number; display_name: string | null };

function messageJson(row: MessageRow) {
  return {
    id: row.id,
    sender: { user_id: row.sender_id, display_name: row.display_name },
    content: row.content,
    created_at: Number(row.created_at),
  };
}

export async function listChatMessages(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireAccess(env, companyId, user.id);
  const url = new URL(request.url);
  const channel = await resolveChannel(env, companyId, user.id, url.searchParams.get("with"));
  const afterRaw = url.searchParams.get("after");
  if (afterRaw != null && !/^\d{1,15}$/.test(afterRaw)) fail(400, "invalid_field");
  const select = `SELECT c.id, c.sender_id, c.content, c.created_at, u.display_name
    FROM chat_messages c LEFT JOIN users u ON u.id = c.sender_id
    WHERE c.company_id = ? AND c.channel = ?`;
  let rows: MessageRow[];
  if (afterRaw != null) {
    const result = await env.DB.prepare(`${select} AND c.created_at > ? ORDER BY c.created_at ASC, c.rowid ASC LIMIT ?`)
      .bind(companyId, channel, Number(afterRaw), PAGE_SIZE)
      .all<MessageRow>();
    rows = result.results ?? [];
  } else {
    const result = await env.DB.prepare(`${select} ORDER BY c.created_at DESC, c.rowid DESC LIMIT ?`)
      .bind(companyId, channel, PAGE_SIZE)
      .all<MessageRow>();
    rows = (result.results ?? []).reverse();
  }
  return json(200, { channel: channel === "general" ? "general" : "dm", messages: rows.map(messageJson) });
}

export async function postChatMessage(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireAccess(env, companyId, user.id);
  const url = new URL(request.url);
  const body = await readJson(request);
  const withId = typeof body.with === "string" && body.with ? body.with : url.searchParams.get("with");
  const channel = await resolveChannel(env, companyId, user.id, withId);
  const content = parseMessage(body.content);
  const limited = await rateLimit(env.DB, "chat", clientIp(request), user.id, CHAT_RATE);
  if (!limited.ok) fail(429, "rate_limited", undefined, { "Retry-After": String(limited.retryAfter) });
  const row: MessageRow = {
    id: crypto.randomUUID(),
    sender_id: user.id,
    content,
    created_at: Date.now(),
    display_name: user.display_name,
  };
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO chat_messages (id, company_id, channel, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(row.id, companyId, channel, row.sender_id, row.content, row.created_at),
    // Keep each company's history bounded: drop the oldest messages past the cap.
    env.DB.prepare(
      `DELETE FROM chat_messages WHERE company_id = ? AND id IN (
         SELECT id FROM chat_messages WHERE company_id = ? ORDER BY created_at DESC LIMIT -1 OFFSET ?
       )`,
    ).bind(companyId, companyId, COMPANY_MESSAGE_CAP),
  ]);
  return json(201, { message: messageJson(row) });
}

/** Latest message per conversation the user can see, for the chat list. */
export async function chatOverview(request: Request, env: Env, companyId: string): Promise<Response> {
  const user = await requireUser(request, env);
  await requireAccess(env, companyId, user.id);
  const rows = await env.DB.prepare(
    `SELECT c.channel, c.sender_id, c.content, c.created_at
     FROM chat_messages c
     JOIN (
       SELECT channel, MAX(created_at) AS last_at FROM chat_messages
       WHERE company_id = ?1 AND (channel = 'general' OR channel LIKE ?2 OR channel LIKE ?3)
       GROUP BY channel
     ) latest ON latest.channel = c.channel AND latest.last_at = c.created_at
     WHERE c.company_id = ?1`,
  )
    .bind(companyId, `dm:${user.id}:%`, `dm:%:${user.id}`)
    .all<{ channel: string; sender_id: string; content: string; created_at: number }>();
  const conversations = (rows.results ?? []).map((row) => {
    let key = "general";
    if (row.channel.startsWith("dm:")) {
      const [, a, b] = row.channel.split(":");
      key = a === user.id ? b! : a!;
    }
    return {
      key,
      last: { sender_id: row.sender_id, preview: row.content.slice(0, 120), created_at: Number(row.created_at) },
    };
  });
  return json(200, { conversations });
}
