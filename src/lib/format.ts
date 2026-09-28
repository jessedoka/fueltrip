import { KM_PER_MI } from "./vehicles";

export type Units = "mi" | "km";

export function formatDuration(min: number): string {
  const total = Math.round(min);
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatDistance(km: number, units: Units): string {
  const value = units === "mi" ? km / KM_PER_MI : km;
  return `${value < 10 ? value.toFixed(1) : Math.round(value).toLocaleString("en-GB")} ${units}`;
}

export function formatMoney(pence: number): string {
  return `£${(pence / 100).toFixed(2)}`;
}

export function formatPpl(pence: number): string {
  return `${pence.toFixed(1)}p`;
}

export function formatClock(date: Date): string {
  return date.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

export function addMinutes(iso: string, min: number): Date {
  return new Date(new Date(iso).getTime() + min * 60_000);
}

/** "2 hours ago" style label for price freshness. */
export function formatAgo(iso: string, now = Date.now()): string {
  const min = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  return `${d} days ago`;
}
