import type { Reminder } from "@fridgedoor/domain/reminders";

interface Timing {
  readonly label: string;
  readonly date: string | null;
  readonly clock: string | null;
  readonly dateTime: string | null;
}

const parts = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;

/** Format actual schedule values in the household zone. Untimed chores keep their date or day part. */
export function reminderTiming(timeZone: string, locale?: string) {
  const day = new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    dateStyle: "medium",
    timeZone,
  });

  const calendarDay = new Intl.DateTimeFormat(locale, {
    calendar: "gregory",
    dateStyle: "medium",
    timeZone: "UTC",
  });

  const clockOptions: Intl.DateTimeFormatOptions = {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };

  const clock = new Intl.DateTimeFormat(locale, clockOptions);
  const seconds = new Intl.DateTimeFormat(locale, { ...clockOptions, second: "2-digit" });

  const at = (label: string, instant: string): Timing => {
    const date = Date.parse(instant);

    const clockTime = date % 60_000 === 0 ? clock : seconds;

    return { label, date: day.format(date), clock: clockTime.format(date), dateTime: instant };
  };

  return ({ kind, dueAt, expiresAt, chore }: typeof Reminder.Type): ReadonlyArray<Timing> => {
    if (kind === "departure") {
      const leave = at("Leave", dueAt);

      return expiresAt === null ? [leave] : [leave, at("Starts", expiresAt)];
    }

    if (kind === "event") return expiresAt === null ? [] : [at("Starts", expiresAt)];

    if (chore === null) return [];

    if (chore.dueAt !== null) {
      const label = chore.partOfDay === null ? "Due" : `${parts[chore.partOfDay]} · Due`;

      return [at(label, chore.dueAt)];
    }

    if (chore.day === null && chore.partOfDay === null) return [];

    return [
      {
        label: chore.partOfDay === null ? "Due" : parts[chore.partOfDay],
        date: chore.day === null ? null : calendarDay.format(Date.parse(chore.day)),
        clock: null,
        dateTime: chore.day,
      },
    ];
  };
}

/** Use the same timing in action names and announcements as in the visible row. */
export function reminderTimingLabel({ label, date, clock }: Timing) {
  return label + (date === null ? "" : ` ${date}`) + (clock === null ? "" : ` at ${clock}`);
}
