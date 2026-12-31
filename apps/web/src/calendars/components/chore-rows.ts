import type { Member } from "@fridgedoor/domain/members";
import type { VersionedTaskOccurrence } from "@fridgedoor/domain/tasks";
import { repeatedCalendarTime } from "#domain/calendars/calendar-time-zones";
import { chorePeriod } from "#domain/calendars/chore-period";
import { dayLabel, deadlineOf, taskClock } from "#domain/tasks/board-time";
import { observeTaskCompletion } from "#tasks/components/task-completion";

const parts = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

const states = { done: "Done", pending: null, late: "Late", missed: "Missed", skipped: "Skipped" };

function choreOwners(members: ReadonlyArray<typeof Member.Type>) {
  const roster = new Map(members.map((person) => [person.id, person]));
  const names = Map.groupBy(members, (person) => person.name.trim());

  const name = (id: string) => {
    const person = roster.get(id);

    if (person === undefined) return "Unknown member";
    const label = person.name.trim();

    return names.get(label)?.length === 1 ? label : label + " · Member " + id;
  };

  const owner = (memberId: string | null, assignees: ReadonlyArray<string>) =>
    memberId !== null
      ? name(memberId)
      : assignees.length > 0
        ? "Shared · " + assignees.map(name).join(", ")
        : "Up for grabs";

  return { roster, name, owner };
}

function choreTime(occurrence: VersionedTaskOccurrence, timeZone: string) {
  if (occurrence.dueInstant === null || occurrence.due?._tag === "Date")
    return { minute: undefined, clock: null };
  const local = Temporal.Instant.from(occurrence.dueInstant).toZonedDateTimeISO(timeZone);

  const clock = repeatedCalendarTime(local)
    ? new Intl.DateTimeFormat(undefined, {
        hour: "numeric",
        minute: "2-digit",
        timeZone,
        timeZoneName: "shortOffset",
      })
        .format(local.epochMilliseconds)
        .replace(/\s+(?=(?:AM|PM)\b)/gu, "\u00a0")
    : taskClock(occurrence, timeZone);

  return { minute: local.hour * 60 + local.minute, clock };
}

/** Chores at the same wall minute share a point. Name each exact time, including repeated hours. */
export function timedChorePoints(
  occurrences: ReadonlyArray<VersionedTaskOccurrence>,
  timeZone: string,
  members: ReadonlyArray<typeof Member.Type>,
) {
  const points = new Map<string, Map<number, string>>();
  const { owner } = choreOwners(members);

  for (const occurrence of occurrences) {
    const { clock, minute } = choreTime(occurrence, timeZone);

    if (minute === undefined) continue;
    const times = points.get(occurrence.day) ?? new Map<number, string>();
    const prefix = times.get(minute) ?? dayLabel(occurrence.day);
    const names = occurrence.slots.map((slot) => owner(slot.memberId, occurrence.assignees));
    const part = occurrence.partOfDay === null ? "" : " · " + parts[occurrence.partOfDay];
    times.set(
      minute,
      prefix + " · " + clock + " · " + occurrence.title + " · " + names.join(", ") + part,
    );
    points.set(occurrence.day, times);
  }

  return points;
}

/** A personal slot has one actor. A shared slot stays shared even when a person gets credit. */
export function calendarChoreRows(
  occurrences: ReadonlyArray<VersionedTaskOccurrence>,
  {
    date,
    today,
    dayCount,
    timeZone,
    members,
    member,
  }: {
    readonly date: string;
    readonly today?: string | undefined;
    readonly dayCount: number;
    readonly timeZone: string;
    readonly members: ReadonlyArray<typeof Member.Type>;
    readonly member?: string | undefined;
  },
) {
  const { roster, name, owner } = choreOwners(members);

  const order = (item: VersionedTaskOccurrence) =>
    item.partOfDay !== null && item.due?._tag === "Date"
      ? deadlineOf(item, timeZone)
      : Date.parse(item.dueInstant ?? item.day);

  const { start } = chorePeriod(date, dayCount);

  return occurrences
    .filter(({ day }) => day === date || (date === today && day < start))
    .toSorted((a, b) => order(a) - order(b))
    .flatMap((occurrence) => {
      const { taskId, occurrenceKey, title, partOfDay, assignees, day } = occurrence;
      const { clock, minute } = choreTime(occurrence, timeZone);
      const carried = day < date;
      const selected = member !== undefined && assignees.includes(member) ? member : null;

      return occurrence.slots.map((slot) => {
        const { status, completedBy } = slot;
        const key = JSON.stringify([occurrence.id, slot.memberId]);
        const memberId = slot.memberId ?? selected;

        const observed = observeTaskCompletion(
          occurrence,
          slot.memberId,
          memberId === null ? null : roster.get(memberId)?.version,
        );

        const target = { taskId, occurrenceKey, partOfDay, memberId };
        const checked = status === "done";

        const action =
          observed === undefined || status === "missed" || status === "skipped"
            ? undefined
            : {
                target,
                observed,
                timeZone,
                status: checked ? ("undo" as const) : ("done" as const),
              };

        const detail = [
          owner(slot.memberId, assignees),
          carried && "Due " + dayLabel(day),
          partOfDay !== null && parts[partOfDay],
          clock,
          checked && completedBy !== null && slot.memberId === null
            ? "Done by " + name(completedBy)
            : states[status],
        ]
          .filter(Boolean)
          .join(" · ");

        return {
          key,
          ownerId: slot.memberId,
          title,
          checked,
          minute: carried ? undefined : minute,
          detail,
          action,
          carried,
          identity: JSON.stringify([date, member, key, action]),
        };
      });
    });
}
