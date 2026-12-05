import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAmountToken, ruleParse, sanitizeModelEntries } from "./entry-assist.ts";

const TODAY = "2026-12-05";

test("amount formats", () => {
  assert.equal(parseAmountToken("300 000", undefined), 300000);
  assert.equal(parseAmountToken("300.000", undefined), 300000);
  assert.equal(parseAmountToken("300,000", undefined), 300000);
  assert.equal(parseAmountToken("300", "k"), 300000);
  assert.equal(parseAmountToken("300", "e"), 300000);
  assert.equal(parseAmountToken("300", "ezer"), 300000);
  assert.equal(parseAmountToken("1,5", "millió"), 1500000);
  assert.equal(parseAmountToken("2", "m"), 2000000);
  assert.equal(parseAmountToken("4500", "Ft"), 4500);
  assert.equal(parseAmountToken("0", undefined), null);
});

test("English: earned and lost", () => {
  const out = ruleParse("We earned $300,000, lost $100,000", TODAY);
  assert.equal(out.length, 2);
  assert.deepEqual([out[0]!.type, out[0]!.amount], ["income", 300000]);
  assert.deepEqual([out[1]!.type, out[1]!.amount], ["expense", 100000]);
  assert.equal(out[0]!.entry_date, TODAY);
});

test("Hungarian sentence with categories", () => {
  const out = ruleParse("Kerestünk 300 000 Ft-ot a standon, és elköltöttünk 100 ezret anyagokra.", TODAY);
  assert.equal(out.length, 2);
  assert.equal(out[0]!.type, "income");
  assert.equal(out[0]!.amount, 300000);
  assert.equal(out[0]!.category, "sales");
  assert.equal(out[1]!.type, "expense");
  assert.equal(out[1]!.amount, 100000);
  assert.equal(out[1]!.category, "materials");
});

test("plus and minus lines", () => {
  const out = ruleParse("+50000 süti\n-12000 vonatjegy", TODAY);
  assert.deepEqual(out.map((e) => [e.type, e.amount, e.category]), [["income", 50000, "sales"], ["expense", 12000, "travel"]]);
});

test("dates are not amounts", () => {
  const out = ruleParse("2026. 12. 05. kerestünk 20000-et", TODAY);
  assert.equal(out.length, 1);
  assert.equal(out[0]!.amount, 20000);
});

test("dollar amounts", () => {
  const out = ruleParse("Sold cookies for $1,250 and paid $40 for the stand rent", TODAY);
  assert.deepEqual(out.map((e) => [e.type, e.amount]), [["income", 1250], ["expense", 40]]);
});

test("off-topic text gives nothing", () => {
  assert.deepEqual(ruleParse("Mi legyen a következő feladat?", TODAY), []);
  assert.deepEqual(ruleParse("Hány tagunk van? 5", TODAY), []);
});

test("model output is validated", () => {
  const out = sanitizeModelEntries(
    {
      entries: [
        { type: "income", amount: 300000, category: "sales", entry_date: "2026-12-04", note: "Stand" },
        { type: "expense", amount: "100 000", category: "nonsense", entry_date: "2030-01-01", note: "x" },
        { type: "gift", amount: 5 },
        { type: "income", amount: -5 },
      ],
    },
    TODAY,
  );
  assert.ok(out);
  assert.equal(out!.length, 3);
  assert.equal(out![0]!.entry_date, "2026-12-04");
  assert.equal(out![1]!.amount, 100000);
  assert.equal(out![1]!.category, "other");
  assert.equal(out![1]!.entry_date, TODAY);
  assert.equal(out![2]!.amount, 5);
  assert.equal(sanitizeModelEntries("nope", TODAY), null);
});
