import assert from "node:assert/strict";
import { test } from "node:test";
import { CATEGORIES, computeAnalytics, customRangeError, type LedgerRow } from "./analytics.ts";
import { entryDateAllowed } from "./dates.ts";

const NOW = new Date("2026-12-04T12:00:00+01:00");

function row(partial: Pick<LedgerRow, "id" | "type" | "amount" | "entry_date" | "category"> & { created_at?: number }): LedgerRow {
  return {
    id: partial.id,
    type: partial.type,
    amount: partial.amount,
    currency: "USD",
    entry_date: partial.entry_date,
    category: partial.category,
    note: null,
    created_by: { user_id: "u1", display_name: "Ada" },
    created_at: partial.created_at ?? 1,
    updated_by: null,
    updated_at: null,
  };
}

const FIXTURE: LedgerRow[] = [
  row({ id: "1", type: "income", amount: 80000, entry_date: "2026-12-01", category: "sales", created_at: 1 }),
  row({ id: "2", type: "expense", amount: 15000, entry_date: "2026-12-02", category: "materials", created_at: 2 }),
  row({ id: "3", type: "expense", amount: 10000, entry_date: "2026-12-03", category: "fees", created_at: 3 }),
  row({ id: "4", type: "income", amount: 1000, entry_date: "2026-12-04", category: "sales", created_at: 4 }),
  row({ id: "5", type: "income", amount: 40000, entry_date: "2026-11-15", category: "sales", created_at: 5 }),
  row({ id: "6", type: "expense", amount: 10000, entry_date: "2026-11-20", category: "materials", created_at: 6 }),
  row({ id: "7", type: "income", amount: 5000, entry_date: "2026-01-10", category: "sales", created_at: 7 }),
  row({ id: "8", type: "expense", amount: 2000, entry_date: "2025-06-01", category: "travel", created_at: 8 }),
  row({ id: "9", type: "expense", amount: 3000, entry_date: "2026-08-01", category: "other", created_at: 9 }),
  row({ id: "10", type: "income", amount: 100, entry_date: "2026-07-15", category: "materials", created_at: 10 }),
  row({ id: "11", type: "income", amount: 500, entry_date: "2024-01-01", category: "sales", created_at: 11 }),
];

test("category order is the fixed five", () => {
  assert.deepEqual(CATEGORIES, ["sales", "materials", "travel", "fees", "other"]);
});

test("this month, an empty month, a negative month, and cash outside the range", () => {
  const report = computeAnalytics(FIXTURE, NOW, "this_month");
  assert.equal(report.income, 81000);
  assert.equal(report.expense, 25000);
  assert.equal(report.net, 56000);
  assert.equal(report.cash_position, 86600);
  assert.equal(report.comparison.this_month.net, 56000);
  assert.equal(report.comparison.last_month.income, 40000);
  assert.equal(report.comparison.last_month.expense, 10000);
  assert.equal(report.comparison.last_month.net, 30000);
  assert.equal(report.comparison.net_delta, 26000);
  assert.deepEqual(
    report.categories.map((item) => item.category),
    ["sales", "materials", "travel", "fees", "other"],
  );
  assert.deepEqual(report.categories[0], { category: "sales", income: 81000, expense: 0, net: 81000 });
  assert.deepEqual(report.categories[1], { category: "materials", income: 0, expense: 15000, net: -15000 });
  assert.equal(report.monthly.length, 12);
  assert.equal(report.monthly[0]?.month, "2026-01");
  assert.equal(report.monthly[11]?.month, "2026-12");
  assert.deepEqual(report.monthly.find((item) => item.month === "2026-02"), {
    month: "2026-02",
    income: 0,
    expense: 0,
    net: 0,
  });
  assert.deepEqual(report.monthly.find((item) => item.month === "2026-08"), {
    month: "2026-08",
    income: 0,
    expense: 3000,
    net: -3000,
  });
  assert.equal(report.recent.length, 10);
  assert.equal(report.recent[0]?.id, "4");
  assert.equal(report.recent.some((item) => item.id === "8"), true);
  assert.equal(report.disclaimer, "manual_entries_only");
});

test("cash position ignores the selected range, including a negative custom range", () => {
  const year = computeAnalytics(FIXTURE, NOW, "this_year");
  assert.equal(year.from, "2026-01-01");
  assert.equal(year.to, "2026-12-04");
  assert.equal(year.income, 126100);
  assert.equal(year.expense, 38000);
  assert.equal(year.net, 88100);
  assert.equal(year.cash_position, 86600);

  const august = computeAnalytics(FIXTURE, NOW, "custom", { from: "2026-08-01", to: "2026-08-31" });
  assert.equal(august.net, -3000);
  assert.equal(august.cash_position, 86600);
  assert.equal(august.comparison.net_delta, 26000);

  const all = computeAnalytics(FIXTURE, NOW, "all");
  assert.equal(all.from, null);
  assert.equal(all.to, null);
  assert.equal(all.net, 86600);
  assert.equal(all.cash_position, 86600);
});

test("custom range rejects a span over ten years and entry dates two days ahead", () => {
  assert.equal(customRangeError("2016-01-01", "2026-01-01"), null);
  assert.equal(customRangeError("2016-01-01", "2026-01-02"), "span");
  assert.equal(customRangeError("2026-02-01", "2026-01-01"), "order");
  assert.equal(entryDateAllowed("2026-12-05", "2026-12-04"), true);
  assert.equal(entryDateAllowed("2026-12-06", "2026-12-04"), false);
  assert.equal(entryDateAllowed("2016-12-04", "2026-12-04"), true);
  assert.equal(entryDateAllowed("2016-12-03", "2026-12-04"), false);
});
