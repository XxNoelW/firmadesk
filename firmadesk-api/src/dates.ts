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
