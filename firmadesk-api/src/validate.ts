const CONTROL = /[\u0000-\u001F\u007F]/;

export function parseEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 6 || email.length > 120) return null;
  if (email.includes("<") || email.includes(">")) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

export function parsePassword(value: unknown): { ok: true; password: string } | { ok: false; code: "password_too_short" | "password_too_long" } {
  if (typeof value !== "string" || value.length < 8) return { ok: false, code: "password_too_short" };
  if (value.length > 200) return { ok: false, code: "password_too_long" };
  return { ok: true, password: value };
}

export function parseDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (CONTROL.test(value)) return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) return null;
  return name;
}

export function parseCompanyName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (CONTROL.test(value)) return null;
  const name = value.trim();
  if (name.length < 2 || name.length > 80) return null;
  return name;
}

export function parseLanguage(value: unknown): "hu" | "en" | "missing" | "invalid" {
  if (value === undefined) return "missing";
  if (value === "hu" || value === "en") return value;
  return "invalid";
}
