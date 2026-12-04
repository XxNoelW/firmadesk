export const MESSAGES: Record<string, string> = {
  invalid_json: "A kérés törzse nem érvényes JSON.",
  invalid_email: "Érvénytelen e-mail-cím.",
  password_too_short: "A jelszó legalább 8 karakter legyen.",
  password_too_long: "A jelszó legfeljebb 200 karakter lehet.",
  invalid_display_name: "A megjelenített név 2–40 karakter legyen.",
  invalid_language: "A nyelv csak hu vagy en lehet.",
  invalid_name: "A cégnév 2–80 karakter legyen.",
  invalid_code_format: "A kód formátuma érvénytelen.",
  invalid_field: "Érvénytelen mező.",
  invalid_amount: "Az összeg 1 és 1 000 000 000 közötti egész forint legyen.",
  invalid_type: "A típus csak bevétel vagy kiadás lehet.",
  invalid_category: "Ismeretlen kategória.",
  invalid_date: "Érvénytelen dátum.",
  invalid_note: "A megjegyzés legfeljebb 500 karakter lehet.",
  transaction_limit: "A cég elérte a tételek számának korlátját (5000).",
  invalid_title: "A feladat címe 1–120 karakter legyen.",
  invalid_description: "A leírás legfeljebb 2000 karakter lehet.",
  invalid_status: "Az állapot csak teendő, folyamatban vagy kész lehet.",
  invalid_assignee: "A felelős nem tagja a cégnek.",
  task_limit: "A cég elérte a feladatok számának korlátját (1000).",
  ai_disabled: "A cég tulajdonosa kikapcsolta a tanácsadót.",
  ai_cap_reached: "Mára elfogytak a tanácsadó üzenetei.",
  ai_unavailable: "A tanácsadó most nem elérhető. Próbáld újra később.",
  invalid_role: "Ez a szerep itt nem állítható be.",
  email_taken: "Ez az e-mail-cím már foglalt.",
  already_member: "Már tagja vagy ennek a cégnek.",
  company_limit: "Elérted a saját cégek számának korlátját (20).",
  membership_limit: "Elérted a tagságok számának korlátját (50).",
  member_limit: "A cég elérte a taglétszám korlátját (50).",
  invalid_credentials: "Hibás e-mail vagy jelszó.",
  unauthorized: "Bejelentkezés szükséges.",
  forbidden: "Ehhez nincs jogosultságod.",
  owner_must_transfer: "Tulajdonosként előbb add át a céget, utána léphetsz ki.",
  cannot_modify_owner: "A tulajdonost nem lehet így módosítani. Használd az átadást.",
  invalid_code: "Érvénytelen vagy visszavont kód.",
  not_found: "Nincs ilyen adat, vagy nincs hozzáférésed.",
  rate_limited: "Túl sok próbálkozás. Próbáld újra később.",
  method_not_allowed: "Ez a HTTP-metódus nem engedélyezett.",
  body_too_large: "A kérés törzse túl nagy.",
  internal_error: "Váratlan hiba történt.",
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
    headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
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
