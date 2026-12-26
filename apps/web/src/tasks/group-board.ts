import type { Member } from "@fridgedoor/domain/members";
import type { PartOfDay, TaskOccurrence, TaskSlot, TaskView } from "@fridgedoor/domain/tasks";
import { dayLabel, deadlineOf } from "./board-time.ts";

type Member = typeof Member.Type;

export type Slot = typeof TaskSlot.Type;

export interface BoardRow {
  readonly occurrence: TaskOccurrence;
  readonly slots: ReadonlyArray<Slot>;
  readonly credit: Member | null;
  readonly late: boolean;
  /** Done or skipped after its deadline, so it keeps the place it had while late. */
  readonly finishedLate: boolean;
  readonly priority: number;
}

export interface Section {
  readonly id: string;
  readonly title: string | null;
  readonly member?: Member;
  readonly rows: Array<BoardRow>;
}

const parts = [
  ["morning", "Morning"],
  ["afternoon", "Afternoon"],
  ["evening", "Evening"],
  [null, "Anytime"],
] as const;

const partKey = (part: PartOfDay | null) => part ?? "anytime";

const compareText = (a: string, b: string) => (a < b ? -1 : Number(a > b));

const dueMillis = (due: string | null) =>
  due === null ? Number.MAX_SAFE_INTEGER : Date.parse(due);

const unfinished = (status: Slot["status"]) => status === "pending" || status === "late";

export function groupBoard(
  view: TaskView,
  occurrences: ReadonlyArray<TaskOccurrence>,
  members: ReadonlyArray<Member>,
  {
    today,
    days,
    positions,
    timeZone,
    orderingStatus = (_, slot) => slot.status,
  }: {
    readonly today: string;
    readonly days: ReadonlyArray<string>;
    readonly positions: ReadonlyMap<string, number>;
    readonly timeZone: string;
    readonly orderingStatus?: (occurrence: TaskOccurrence, slot: Slot) => Slot["status"];
  },
): ReadonlyArray<Section> {
  const { filter } = view;
  const sections = new Map<string, Section>();

  const add = (id: string, title: string | null, member?: Member) =>
    sections.set(id, { id, title, ...(member && { member }), rows: [] });

  const included = (id: string) => filter.members?.includes(id) ?? true;

  if (view.groupBy === "member") {
    for (const member of members) {
      if (included(member.id)) add(`member:${member.id}`, member.name, member);
    }

    if (filter.includeUnassigned) add("unassigned", "Up for Grabs");
  }

  if (view.groupBy === "partOfDay") {
    for (const [part, title] of parts) {
      if (filter.partsOfDay === null || (part !== null && filter.partsOfDay.includes(part))) {
        add(partKey(part), title);
      }
    }
  }

  if (view.groupBy === "due") {
    for (const day of days) add(day, dayLabel(day));
  }

  if (view.groupBy === "none") add("all", null);

  for (const occurrence of occurrences) {
    const { assignees, completion, partOfDay } = occurrence;

    if (
      filter.partsOfDay !== null &&
      (partOfDay === null || !filter.partsOfDay.includes(partOfDay))
    )
      continue;

    if (assignees.length === 0 ? !filter.includeUnassigned : !assignees.some(included)) continue;

    const slots = occurrence.slots.filter(
      (slot) =>
        (slot.memberId === null || included(slot.memberId)) &&
        (slot.status !== "done" || filter.showCompleted) &&
        (slot.status !== "skipped" || filter.showSkipped),
    );

    if (slots.length === 0) continue;

    const append = (key: string, visible: ReadonlyArray<Slot>) => {
      const section = sections.get(key);
      const statuses = visible.map((slot) => orderingStatus(occurrence, slot));

      const late = statuses.some(
        (status) => status === "late" || (unfinished(status) && occurrence.day < today),
      );

      const settled = view.settled && statuses.every((status) => !unfinished(status));

      const deadline = deadlineOf(occurrence, timeZone);

      const finishedLate = visible.some(
        ({ status, at }) => !unfinished(status) && at !== null && Date.parse(at) >= deadline,
      );

      section?.rows.push({
        occurrence,
        slots: visible,
        credit: section.member ?? null,
        late: visible.some(
          ({ status }) => status === "late" || (unfinished(status) && occurrence.day < today),
        ),
        finishedLate,
        priority: settled ? 2 : -Number(late || finishedLate),
      });
    };

    switch (view.groupBy) {
      case "member":
        if (assignees.length === 0) append("unassigned", slots);
        else if (completion === "each") {
          for (const slot of slots) append(`member:${slot.memberId}`, [slot]);
        } else {
          for (const id of assignees) append(`member:${id}`, slots);
        }

        break;
      case "partOfDay":
        append(partKey(partOfDay), slots);
        break;
      case "due":
        if (!sections.has(occurrence.day)) add(occurrence.day, dayLabel(occurrence.day));
        append(occurrence.day, slots);
        break;
      case "none":
        append("all", slots);
        break;
    }
  }

  const order = (a: BoardRow, b: BoardRow) => {
    const left = a.occurrence;
    const right = b.occurrence;

    switch (view.sort) {
      case "manual":
        return (positions.get(left.taskId) ?? 0) - (positions.get(right.taskId) ?? 0);
      case "due":
        return (
          compareText(left.day, right.day) ||
          dueMillis(left.dueInstant) - dueMillis(right.dueInstant)
        );
      case "title":
        return compareText(left.title, right.title);
    }
  };

  const result = Array.from(sections.values());

  if (view.groupBy === "due") result.sort((a, b) => compareText(a.id, b.id));

  for (const { rows } of result) {
    rows.sort(
      (a, b) =>
        a.priority - b.priority ||
        order(a, b) ||
        (view.sort === "manual" ? compareText(a.occurrence.taskId, b.occurrence.taskId) : 0) ||
        compareText(a.occurrence.id, b.occurrence.id) ||
        compareText(a.slots[0]?.memberId ?? "", b.slots[0]?.memberId ?? ""),
    );
  }

  return result;
}
