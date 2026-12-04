import { sha256Hex } from "./bytes.ts";

export const WINDOW_MS = 15 * 60 * 1000;
export const RATE_MAX = 10;

export function nextBucket(
  prev: { attempts: number; window_start: number } | null,
  now: number,
  windowMs = WINDOW_MS,
): { attempts: number; window_start: number } {
  if (!prev || prev.window_start < now - windowMs) return { attempts: 1, window_start: now };
  return { attempts: prev.attempts + 1, window_start: prev.window_start };
}

export function retryAfterSeconds(windowStart: number, now: number, windowMs = WINDOW_MS): number {
  return Math.max(1, Math.ceil((windowStart + windowMs - now) / 1000));
}

export function clientIp(request: Request): string {
  const raw = (request.headers.get("CF-Connecting-IP") ?? "").trim().slice(0, 80);
  return raw || "local";
}

export async function rateLimit(
  db: D1Database,
  action: string,
  ip: string,
  identity: string,
  max = RATE_MAX,
): Promise<{ ok: true } | { ok: false; retryAfter: number }> {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  await db.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(cutoff).run();
  const bucket = await sha256Hex(`${action}|${ip}|${identity}`);
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (bucket, attempts, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT(bucket) DO UPDATE SET
         attempts = CASE WHEN rate_limits.window_start < ?3 THEN 1 ELSE rate_limits.attempts + 1 END,
         window_start = CASE WHEN rate_limits.window_start < ?3 THEN ?2 ELSE rate_limits.window_start END
       RETURNING attempts, window_start`,
    )
    .bind(bucket, now, cutoff)
    .first<{ attempts: number; window_start: number }>();
  const state = row ?? { attempts: 1, window_start: now };
  if (state.attempts > max) {
    return { ok: false, retryAfter: retryAfterSeconds(state.window_start, now) };
  }
  return { ok: true };
}
