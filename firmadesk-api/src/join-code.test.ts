import assert from "node:assert/strict";
import { test } from "node:test";
import { ALPHABET, decryptCode, encryptCode, generateCode, hyphenate, normalizeJoinCode } from "./join-code.ts";
import { sha256Hex } from "./bytes.ts";

const KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

test("normalize strips separators and rejects ambiguous characters", () => {
  assert.equal(normalizeJoinCode("7k2m-q9pl"), "7K2MQ9PL");
  assert.equal(normalizeJoinCode("  7K2M q9pl  "), "7K2MQ9PL");
  assert.equal(normalizeJoinCode("7K2M-O9PL"), null);
  assert.equal(normalizeJoinCode("7K2M-19PL"), null);
  assert.equal(normalizeJoinCode("SHORT"), null);
  assert.equal(normalizeJoinCode(12), null);
  assert.equal(hyphenate("7K2MQ9PL"), "7K2M-Q9PL");
});

test("generated codes use the 32-character alphabet", () => {
  for (let i = 0; i < 30; i++) {
    const code = generateCode();
    assert.equal(code.length, 8);
    for (const ch of code) assert.ok(ALPHABET.includes(ch));
  }
});

test("join code encrypts and decrypts without storing plaintext", async () => {
  const plain = "7K2MQ9PL";
  const enc = await encryptCode(plain, KEY);
  assert.notEqual(enc.ciphertext.toLowerCase(), plain.toLowerCase());
  assert.equal(enc.iv.length, 24);
  assert.equal(await decryptCode(enc.ciphertext, enc.iv, KEY), plain);
  const hash = await sha256Hex(plain);
  assert.equal(hash.length, 64);
  assert.notEqual(hash, enc.ciphertext);
});
