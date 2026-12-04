/** Calendar helpers for Europe/Budapest. Phase 2 analytics uses these windows. */

export type Ymd = { year: number; month: number; day: number; iso: string };

export function budapestParts(now: Date = new Date()): Ymd {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Budapest",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  return { year: year!, month: month!, day: day!, iso };
}

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function monthBounds(year: number, month: number): { from: string; to: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = pad2(month);
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${pad2(last)}` };
}

export function previousMonth(year: number, month: number): { year: number; month: number } {
  if (month === 1) return { year: year - 1, month: 12 };
  return { year, month: month - 1 };
}

export function addDaysIso(iso: string, days: number): string {
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  const utc = new Date(Date.UTC(year!, month! - 1, day!));
  utc.setUTCDate(utc.getUTCDate() + days);
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function addYearsIso(iso: string, years: number): string {
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  const nextYear = year! + years;
  const last = new Date(Date.UTC(nextYear, month!, 0)).getUTCDate();
  return `${nextYear}-${pad2(month!)}-${pad2(Math.min(day!, last))}`;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isRealDate(iso: string): boolean {
  if (!DATE_RE.test(iso)) return false;
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  const utc = new Date(Date.UTC(year!, month! - 1, day!));
  return utc.getUTCFullYear() === year && utc.getUTCMonth() === month! - 1 && utc.getUTCDate() === day;
}

/** Entry dates may be at most one Budapest day in the future and ten years in the past. */
export function entryDateAllowed(iso: string, todayIso: string): boolean {
  if (!isRealDate(iso) || !isRealDate(todayIso)) return false;
  return iso >= addYearsIso(todayIso, -10) && iso <= addDaysIso(todayIso, 1);
}

export function last12Months(today: Ymd): string[] {
  const months: string[] = [];
  let year = today.year;
  let month = today.month;
  for (let i = 0; i < 12; i++) {
    months.push(`${year}-${pad2(month)}`);
    const prev = previousMonth(year, month);
    year = prev.year;
    month = prev.month;
  }
  return months.reverse();
}
