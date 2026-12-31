import type { Countdown } from "@fridgedoor/domain/countdowns";

export function nextCountdown(countdowns: ReadonlyArray<Countdown>, day: string, locale: string) {
  const next = countdowns.find(({ date }) => date >= day);

  if (next === undefined) return null;

  const days = Temporal.PlainDate.from(day).until(Temporal.PlainDate.from(next.date)).days;

  const remaining =
    days === 0
      ? "Today"
      : new Intl.NumberFormat(locale, { style: "unit", unit: "day" }).format(days);

  return { name: next.name, date: next.date, remaining };
}
