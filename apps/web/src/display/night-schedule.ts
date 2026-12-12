import type { NightScheduleWrite } from "@fridgedoor/domain/displays";

export function isNightScheduled(
  { enabled, start, end }: typeof NightScheduleWrite.Type,
  now: number,
  timeZone?: string,
): boolean {
  if (!enabled) return false;

  const local = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(now);

  return start < end ? start <= local && local < end : local >= start || local < end;
}
