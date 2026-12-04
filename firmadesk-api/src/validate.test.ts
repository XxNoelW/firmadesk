import assert from "node:assert/strict";
import { test } from "node:test";
import { parseDisplayName, parseEmail, parseLanguage, parsePassword } from "./validate.ts";
import { budapestParts, monthBounds, previousMonth } from "./dates.ts";

test("email normalize trims, lowercases, and rejects bad shapes", () => {
  assert.equal(parseEmail("  Ada@Example.COM "), "ada@example.com");
  assert.equal(parseEmail("a@b.c"), null);
  assert.equal(parseEmail("not-an-email"), null);
  assert.equal(parseEmail("a<b>@c.com"), null);
  assert.equal(parseEmail(`${"x".repeat(110)}@example.com`), null);
});

test("display name collapses whitespace and rejects controls", () => {
  assert.equal(parseDisplayName("  Ada   Lovelace "), "Ada Lovelace");
  assert.equal(parseDisplayName("A"), null);
  assert.equal(parseDisplayName("line\nbreak"), null);
  assert.equal(parseDisplayName("x".repeat(41)), null);
});

test("password bounds", () => {
  assert.equal(parsePassword("short").ok, false);
  assert.equal(parsePassword("12345678").ok, true);
  assert.equal(parsePassword("x".repeat(201)).ok, false);
});

test("language defaults as missing and rejects others", () => {
  assert.equal(parseLanguage(undefined), "missing");
  assert.equal(parseLanguage("hu"), "hu");
  assert.equal(parseLanguage("en"), "en");
  assert.equal(parseLanguage("de"), "invalid");
});

test("Budapest month windows", () => {
  const winter = budapestParts(new Date("2026-01-15T22:30:00.000Z"));
  assert.equal(winter.iso, "2026-01-15");
  const newYear = budapestParts(new Date("2026-01-01T00:30:00.000Z"));
  assert.equal(newYear.iso, "2026-01-01");
  assert.deepEqual(monthBounds(2026, 12), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(monthBounds(2028, 2), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(previousMonth(2026, 1), { year: 2025, month: 12 });
  assert.deepEqual(monthBounds(2025, 11), { from: "2025-11-01", to: "2025-11-30" });
});
