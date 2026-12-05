import { addYearsIso, budapestParts, isRealDate, last12Months, monthBounds, previousMonth, type Ymd } from "./dates.ts";

export const CATEGORIES = ["sales", "materials", "travel", "fees", "other"] as const;
export type Category = (typeof CATEGORIES)[number];
export type TxType = "income" | "expense";
export type RangeName = "this_month" | "last_month" | "this_year" | "all" | "custom";

export type Person = { user_id: string; display_name: string | null };

export type LedgerRow = {
  id: string;
  type: TxType;
  amount: number;
  currency: "USD";
  entry_date: string;
  category: string;
  note: string | null;
  created_by: Person;
  created_at: number;
  updated_by: Person | null;
  updated_at: number | null;
};

export type Window = { from: string | null; to: string | null };

export function resolveRange(range: RangeName, today: Ymd, custom?: { from: string; to: string }): Window {
  if (range === "all") return { from: null, to: null };
  if (range === "this_month") return monthBounds(today.year, today.month);
  if (range === "last_month") {
    const prev = previousMonth(today.year, today.month);
    return monthBounds(prev.year, prev.month);
  }
  if (range === "this_year") return { from: `${today.year}-01-01`, to: today.iso };
  return { from: custom?.from ?? null, to: custom?.to ?? null };
}

export function customRangeError(from: string, to: string): "missing" | "order" | "span" | null {
  if (!isRealDate(from) || !isRealDate(to)) return "missing";
  if (from > to) return "order";
  if (to > addYearsIso(from, 10)) return "span";
  return null;
}

function inWindow(date: string, window: Window): boolean {
  if (window.from && date < window.from) return false;
  if (window.to && date > window.to) return false;
  return true;
}

function sums(rows: LedgerRow[]) {
  let income = 0;
  let expense = 0;
  for (const row of rows) {
    if (row.type === "income") income += row.amount;
    else expense += row.amount;
  }
  return { income, expense, net: income - expense };
}

export function computeAnalytics(rows: LedgerRow[], now: Date, range: RangeName, custom?: { from: string; to: string }) {
  const today = budapestParts(now);
  const window = resolveRange(range, today, custom);
  const selected = rows.filter((row) => inWindow(row.entry_date, window));
  const selectedSums = sums(selected);
  const cash = sums(rows);
  const thisMonth = monthBounds(today.year, today.month);
  const prev = previousMonth(today.year, today.month);
  const lastMonth = monthBounds(prev.year, prev.month);
  const thisMonthRows = rows.filter((row) => inWindow(row.entry_date, thisMonth));
  const lastMonthRows = rows.filter((row) => inWindow(row.entry_date, lastMonth));
  const thisMonthSums = sums(thisMonthRows);
  const lastMonthSums = sums(lastMonthRows);
  const categories = CATEGORIES.map((category) => {
    const group = selected.filter((row) => row.category === category);
    const total = sums(group);
    return { category, income: total.income, expense: total.expense, net: total.net };
  });
  const monthly = last12Months(today).map((month) => {
    const group = rows.filter((row) => row.entry_date.slice(0, 7) === month);
    const total = sums(group);
    return { month, income: total.income, expense: total.expense, net: total.net };
  });
  const recent = [...rows]
    .sort((a, b) => {
      if (a.entry_date !== b.entry_date) return a.entry_date < b.entry_date ? 1 : -1;
      return b.created_at - a.created_at;
    })
    .slice(0, 10);
  return {
    currency: "USD" as const,
    range,
    from: window.from,
    to: window.to,
    income: selectedSums.income,
    expense: selectedSums.expense,
    net: selectedSums.net,
    cash_position: cash.net,
    comparison: {
      this_month: { from: thisMonth.from, to: thisMonth.to, ...thisMonthSums },
      last_month: { from: lastMonth.from, to: lastMonth.to, ...lastMonthSums },
      net_delta: thisMonthSums.net - lastMonthSums.net,
    },
    categories,
    monthly,
    recent,
    disclaimer: "manual_entries_only" as const,
  };
}
