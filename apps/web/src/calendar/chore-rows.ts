import type { Member } from "@fridgedoor/domain/members";
import type { VersionedTaskOccurrence } from "@fridgedoor/domain/tasks";
import { dayLabel, deadlineOf, taskClock } from "../tasks/board-time.ts";
import { observeTaskCompletion } from "../tasks/task-completion.ts";

const parts = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" };

const states = { done: "Done", pending: null, late: "Late", missed: "Missed", skipped: "Skipped" };

/** A personal slot has one actor. A shared slot stays shared even when a person gets credit. */
export function calendarChoreRows(
  occurrences: ReadonlyArray<VersionedTaskOccurrence>,
  {
    date,
    timeZone,
    members,
    member,
  }: {
    readonly date: string;
    readonly timeZone: string;
    readonly members: ReadonlyArray<typeof Member.Type>;
    readonly member?: string | undefined;
  },
) {
  const roster = new Map(members.map((person) => [person.id, person]));
  const names = Map.groupBy(members, (person) => person.name.trim());

  const name = (id: string) => {
    const person = roster.get(id);

    if (person === undefined) return "Unknown member";
    const label = person.name.trim();

    return names.get(label)?.length === 1 ? label : label + " · Member " + id;
  };

  const order = (item: VersionedTaskOccurrence) =>
    item.partOfDay !== null && item.due?._tag === "Date"
      ? deadlineOf(item, timeZone)
      : Date.parse(item.dueInstant ?? item.day);

  return occurrences
    .toSorted((a, b) => order(a) - order(b))
    .flatMap((occurrence) => {
      const { taskId, occurrenceKey, title, partOfDay, assignees, day } = occurrence;
      const clock = taskClock(occurrence, timeZone);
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

        const who =
          slot.memberId !== null
            ? name(slot.memberId)
            : assignees.length > 0
              ? "Shared · " + assignees.map(name).join(", ")
              : "Up for grabs";

        const detail = [
          who,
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
          title,
          checked,
          detail,
          action,
          carried,
          identity: JSON.stringify([date, member, key, action]),
        };
      });
    });
}
