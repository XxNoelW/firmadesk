const assert = require("node:assert/strict");
const test = require("node:test");
const codes = require("../js/codes.js");
const dates = require("../js/dates.js");
const money = require("../js/money.js");
const i18n = require("../js/i18n.js");
const qr = require("../js/qr.js");

test("client join-code normalize matches the API rules", () => {
  assert.equal(codes.normalize("7k2m-q9pl"), "7K2MQ9PL");
  assert.equal(codes.normalize("  7K2M q9pl "), "7K2MQ9PL");
  assert.equal(codes.normalize("7K2M-O9PL"), null);
  assert.equal(codes.normalize("7K2M-19PL"), null);
  assert.equal(codes.hyphenate("7K2MQ9PL"), "7K2M-Q9PL");
  assert.equal(codes.ALPHABET.length, 32);
  assert.equal(codes.ALPHABET.includes("0") || codes.ALPHABET.includes("O") || codes.ALPHABET.includes("1") || codes.ALPHABET.includes("I"), false);
});

test("Budapest month windows and HUF formatting", () => {
  assert.equal(dates.budapestParts(new Date("2026-01-15T22:30:00.000Z")).iso, "2026-01-15");
  assert.deepEqual(dates.monthBounds(2026, 12), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(dates.monthBounds(2028, 2), { from: "2028-02-01", to: "2028-02-29" });
  assert.deepEqual(dates.previousMonth(2026, 1), { year: 2025, month: 12 });
  const hu = money.formatAmount(12500, "hu");
  const en = money.formatAmount(12500, "en");
  assert.match(hu, /12[\s\u00a0\u202f]500 Ft/);
  assert.match(en, /12[\s\u00a0\u202f]500 HUF/);
  assert.equal(money.formatAmount(-800, "hu").startsWith("\u2212"), true);
});

test("every Hungarian string has an English twin", () => {
  const missing = i18n.keys().filter((key) => i18n.STR.en[key] == null);
  assert.deepEqual(missing, []);
  assert.equal(i18n.STR.hu["err.invalid_code"], i18n.STR.hu["err.invalid_code_format"]);
  assert.equal(i18n.STR.en["err.invalid_code"], i18n.STR.en["err.invalid_code_format"]);
});

test("vendored QR renders an SVG for a join code", () => {
  const svg = qr.svg("7K2M-Q9PL");
  assert.match(svg, /^<svg/);
  assert.match(svg, /<path/);
  assert.equal(svg.includes("<script"), false);
});
