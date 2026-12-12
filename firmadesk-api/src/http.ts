export const MESSAGES: Record<string, string> = {
  invalid_json: "That request was not valid.",
  invalid_email: "Enter a valid email address.",
  password_too_short: "Use at least 8 characters.",
  password_too_long: "Use at most 200 characters.",
  invalid_display_name: "Use a display name of 2–40 characters.",
  invalid_language: "Language must be Hungarian or English.",
  invalid_name: "Use a company name of 2–80 characters.",
  invalid_code_format: "Invalid or revoked code.",
  invalid_field: "Check the fields and try again.",
  invalid_amount: "Enter a whole amount from 1 to 1,000,000,000 forints.",
  invalid_type: "Type must be income or expense.",
  invalid_category: "Unknown category.",
  invalid_date: "That date is missing, invalid, or outside the allowed window.",
  invalid_note: "Notes can be at most 500 characters.",
  transaction_limit: "This company has reached the entry limit (5000).",
  invalid_title: "The task title must be 1–120 characters.",
  invalid_description: "The description can be at most 2,000 characters.",
  invalid_status: "Status must be to do, in progress, or done.",
  invalid_assignee: "That assignee is not a member of this company.",
  task_limit: "This company has reached the task limit (1000).",
  ai_disabled: "The company owner has turned the advisor off.",
  member_required: "This needs an EDUW membership (Plus, Max or Ultra).",
  api_key_scope: "API keys can only do everyday work in their own company.",
  too_many_keys: "You already have 10 API keys in this company. Delete one first.",
  plan_required: "This needs Super Company. The company owner can get it on the EDUW Account page.",
  ai_cap_reached: "The advisor has no messages left for today.",
  ai_unavailable: "The advisor is unavailable right now. Try again later.",
  invalid_role_name: "A role name must be 1 to 30 characters.",
  invalid_message: "A message must be 1 to 2,000 characters.",
  role_limit: "This company has reached the role limit (30).",
  invalid_role: "That role cannot be set here.",
  email_taken: "That email is already registered.",
  already_member: "You are already a member of this company.",
  company_limit: "You have reached the limit of companies you can own (20).",
  membership_limit: "You have reached the membership limit (50).",
  member_limit: "This company has reached its member limit (50).",
  invalid_credentials: "Wrong email or password.",
  unauthorized: "Please sign in.",
  forbidden: "You do not have permission to do that.",
  owner_must_transfer: "Transfer ownership before you leave.",
  cannot_modify_owner: "The Owner cannot be changed that way.",
  invalid_code: "Invalid or revoked code.",
  not_found: "Nothing was found, or you do not have access.",
  rate_limited: "Too many attempts. Try again later.",
  method_not_allowed: "This HTTP method is not allowed.",
  body_too_large: "That request was too large.",
  internal_error: "Something went wrong. Try again.",
  use_eduw: "FirmaDesk now uses EDUW Account. Tap \"Sign in with EDUW\".",
  eduw_failed: "Signing in with EDUW didn't work. Please try again.",
  eduw_unverified: "Please confirm your email in your EDUW account first.",
};

export const BODY_LIMIT = 8192;
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const OWNED_CAP = 20;
export const MEMBERSHIP_CAP = 50;
export const MEMBER_CAP = 50;

const ALLOWED_ORIGINS = new Set(["https://xxnoelw.github.io"]);
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export class HttpError extends Error {
  status: number;
  code: string;
  messageText: string;
  headers: Record<string, string>;

  constructor(status: number, code: string, messageText: string, headers?: Record<string, string>) {
    super(code);
    this.status = status;
    this.code = code;
    this.messageText = messageText;
    this.headers = headers ?? {};
  }
}

export function fail(status: number, code: string, message?: string, headers?: Record<string, string>): never {
  throw new HttpError(status, code, message ?? MESSAGES[code] ?? MESSAGES.internal_error!, headers);
}

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function empty(status = 204): Response {
  return new Response(null, { status });
}

export function jsonError(err: HttpError): Response {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8" });
  for (const [key, value] of Object.entries(err.headers)) headers.set(key, value);
  return new Response(JSON.stringify({ error: err.code, message: err.messageText }), {
    status: err.status,
    headers,
  });
}

export function corsHeaders(request: Request): Headers {
  const headers = new Headers();
  const origin = request.headers.get("Origin");
  if (origin && (ALLOWED_ORIGINS.has(origin) || LOCAL_ORIGIN.test(origin))) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    headers.set("Access-Control-Max-Age", "86400");
  }
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return headers;
}

export function withCommon(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  corsHeaders(request).forEach((value, key) => headers.set(key, value));
  return new Response(response.body, { status: response.status, headers });
}

export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) fail(400, "invalid_json");
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > BODY_LIMIT) {
      await reader.cancel();
      fail(413, "body_too_large");
    }
    chunks.push(value);
  }
  if (total === 0) fail(400, "invalid_json");
  const buf = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buf.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(buf));
  } catch {
    fail(400, "invalid_json");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) fail(400, "invalid_json");
  return parsed as Record<string, unknown>;
}
