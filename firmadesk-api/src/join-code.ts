import { bytesToHex, hexToBytes, sha256Hex } from "./bytes.ts";

/** 32 characters, no ambiguous 0/O/1/I. Keep in sync with js/codes.js. */
export const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const SEPARATORS = /[\s\-_\u2010-\u2015\u2212./:]+/g;

export function normalizeJoinCode(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const cleaned = input.toUpperCase().replace(SEPARATORS, "");
  if (cleaned.length !== 8) return null;
  for (const ch of cleaned) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return cleaned;
}

export function hyphenate(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  let out = "";
  for (let i = 0; i < 8; i++) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

export async function encryptCode(
  plain: string,
  keyHex: string,
): Promise<{ ciphertext: string; iv: string }> {
  const key = await crypto.subtle.importKey("raw", hexToBytes(keyHex), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return { ciphertext: bytesToHex(new Uint8Array(ct)), iv: bytesToHex(iv) };
}

export async function decryptCode(ciphertextHex: string, ivHex: string, keyHex: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", hexToBytes(keyHex), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: hexToBytes(ivHex) },
    key,
    hexToBytes(ciphertextHex),
  );
  return new TextDecoder().decode(plain);
}

export function joinKeyOrNull(raw: string | undefined): string | null {
  if (!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) return null;
  return raw.toLowerCase();
}

export async function allocateCode(
  db: D1Database,
  keyHex: string,
): Promise<{ plain: string; hash: string; ciphertext: string; iv: string }> {
  for (let i = 0; i < 6; i++) {
    const plain = generateCode();
    const hash = await sha256Hex(plain);
    const existing = await db.prepare("SELECT id FROM join_codes WHERE code_hash = ?").bind(hash).first();
    if (existing) continue;
    const enc = await encryptCode(plain, keyHex);
    return { plain, hash, ciphertext: enc.ciphertext, iv: enc.iv };
  }
  throw new Error("join code allocation failed");
}

export { sha256Hex };
