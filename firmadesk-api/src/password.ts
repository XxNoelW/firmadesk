import { bytesToHex, hexToBytes } from "./bytes.ts";

export const ITERATIONS = 100_000;
export const DUMMY_SALT = "0a0b0c0d0e0f10111213141516171819";
export const DUMMY_HASH = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

export async function hashPassword(
  password: string,
  saltHex?: string,
): Promise<{ hash: string; salt: string }> {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS },
    key,
    256,
  );
  return { hash: bytesToHex(new Uint8Array(bits)), salt: bytesToHex(salt) };
}

export function timingSafeEqual(a: string, b: string): boolean {
  const ae = new TextEncoder().encode(a);
  const be = new TextEncoder().encode(b);
  const len = Math.max(ae.length, be.length);
  let diff = ae.length ^ be.length;
  for (let i = 0; i < len; i++) diff |= (ae[i] ?? 0) ^ (be[i] ?? 0);
  return diff === 0;
}

/** Always runs PBKDF2, including when the user is unknown, so login timing does not reveal the email. */
export async function passwordMatches(
  password: string,
  user: { password_salt: string; password_hash: string } | null,
): Promise<boolean> {
  const salt = user?.password_salt ?? DUMMY_SALT;
  const expected = user?.password_hash ?? DUMMY_HASH;
  const actual = await hashPassword(password, salt);
  const ok = timingSafeEqual(actual.hash, expected);
  return Boolean(user) && ok;
}
