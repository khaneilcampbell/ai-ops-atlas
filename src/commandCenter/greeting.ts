import { formatTime } from "../lib/timezone";

/** "Good morning" before noon, "Good afternoon" until 6 PM, then "Good evening", in Atlas's time zone. */
export function greeting(at: Date | number = Date.now(), timeZone?: string): string {
  const hour = Number(formatTime(at, { hour: "numeric", hourCycle: "h23" }, timeZone)) % 24;
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}
