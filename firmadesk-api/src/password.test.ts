import assert from "node:assert/strict";
import { test } from "node:test";
import { DUMMY_HASH, DUMMY_SALT, hashPassword, passwordMatches, timingSafeEqual } from "./password.ts";
import { newToken } from "./auth.ts";
import { sha256Hex } from "./bytes.ts";

test("password hash is pbkdf2-sha256 hex and verifies", async () => {
  const stored = await hashPassword("correct horse");
  assert.equal(stored.salt.length, 32);
  assert.equal(stored.hash.length, 64);
  assert.equal(stored.hash, stored.hash.toLowerCase());
  assert.equal(await passwordMatches("correct horse", { password_salt: stored.salt, password_hash: stored.hash }), true);
  assert.equal(await passwordMatches("wrong horse!!", { password_salt: stored.salt, password_hash: stored.hash }), false);
});

test("unknown email still runs the dummy hash path", async () => {
  const started = performance.now();
  const unknown = await passwordMatches("not-a-real-password", null);
  const dummyMs = performance.now() - started;
  assert.equal(unknown, false);
  const stored = await hashPassword("another-password");
  const again = performance.now();
  const knownMiss = await passwordMatches("not-a-real-password", {
    password_salt: stored.salt,
    password_hash: stored.hash,
  });
  const realMs = performance.now() - again;
  assert.equal(knownMiss, false);
  assert.ok(dummyMs > 5, `dummy path was too fast (${dummyMs}ms)`);
  assert.ok(realMs > 5, `real path was too fast (${realMs}ms)`);
  assert.ok(dummyMs > realMs / 8, `dummy ${dummyMs}ms vs real ${realMs}ms`);
  assert.equal(DUMMY_SALT.length, 32);
  assert.equal(DUMMY_HASH.length, 64);
});

test("timing-safe compare rejects different lengths", () => {
  assert.equal(timingSafeEqual("abc", "abc"), true);
  assert.equal(timingSafeEqual("abc", "abd"), false);
  assert.equal(timingSafeEqual("abc", "abcd"), false);
});

test("session token is base64url of 32 bytes", async () => {
  const token = newToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal((await sha256Hex(token)).length, 64);
});
