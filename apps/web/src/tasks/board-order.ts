import {
  PartOfDay,
  type Task,
  type TaskOccurrence,
  type TaskOrder,
  type TaskView,
} from "@fridgedoor/domain/tasks";
import { reorder } from "@fridgedoor/components/dnd";
import { Predicate, Schema } from "effect";
import { incompleteStatus } from "./board-time.ts";
import type { Section } from "./group-board.ts";

export const DragSource = Schema.Struct({
  viewId: Schema.String,
  sectionId: Schema.String,
  rowId: Schema.String,
  version: Schema.String,
});

export interface DropTarget {
  readonly sectionId: string;
  readonly rowId: string | null;
  readonly after: boolean;
}

type Move = Pick<TaskOrder[number], "assignees" | "partsOfDay">;

type MoveSection = Pick<Section, "id" | "title">;

const memberId = (section: MoveSection) =>
  section.id.startsWith("member:") ? section.id.slice("member:".length) : null;

const partOf = (section: MoveSection) => (Schema.is(PartOfDay)(section.id) ? section.id : null);

export function sectionMove(
  task: Task,
  groupBy: TaskView["groupBy"],
  from: MoveSection,
  to: MoveSection,
): Move | string {
  if (from.id === to.id) return {};

  if (groupBy === "member") {
    const source = memberId(from);
    const target = memberId(to);

    if (target !== null && task.assignees.includes(target)) {
      return `${to.title} already has this chore.`;
    }

    if (target === null) return { assignees: [] };

    return { assignees: [...task.assignees.filter((id) => id !== source), target] };
  }

  if (groupBy === "partOfDay") {
    const source = partOf(from);
    const target = partOf(to);

    if (target === null) return { partsOfDay: [] };

    if (task.partsOfDay.includes(target)) return `This chore is already in ${to.title}.`;

    return { partsOfDay: [...task.partsOfDay.filter((part) => part !== source), target] };
  }

  return "This view only supports reordering within a section.";
}

/** Map a row boundary to the position it can occupy within its ordering tier. */
export function dropPlacement(
  section: Section,
  taskId: string,
  priority: number,
  target: DropTarget,
) {
  const index = section.rows.findIndex(({ occurrence }) => occurrence.id === target.rowId);

  const boundary =
    index < 0 ? (target.after ? section.rows.length : 0) : index + Number(target.after);

  const candidates = section.rows.filter(
    ({ occurrence, priority: tier }) => occurrence.taskId !== taskId && tier === priority,
  );

  const hit = section.rows[index];

  if (hit !== undefined && candidates.includes(hit)) {
    return { anchor: { id: hit.occurrence.taskId, after: target.after }, target };
  }

  const before = section.rows
    .slice(boundary)
    .find(({ occurrence, priority: tier }) => occurrence.taskId !== taskId && tier === priority);

  const anchorRow = before ?? candidates.at(-1);

  const anchor =
    anchorRow === undefined
      ? null
      : { id: anchorRow.occurrence.taskId, after: before === undefined };

  const nextTier = section.rows.find((row) => row.priority > priority);
  const indicatorRow = anchorRow ?? nextTier ?? section.rows.at(-1);

  return {
    anchor,
    target: {
      sectionId: section.id,
      rowId: indicatorRow?.occurrence.id ?? null,
      after: anchor?.after ?? nextTier === undefined,
    },
  };
}

export function changesSectionOrder(
  section: Section,
  taskId: string,
  priority: number,
  anchor: ReturnType<typeof dropPlacement>["anchor"],
) {
  if (anchor === null) return false;

  const ids = [
    ...new Set(
      section.rows.flatMap(({ occurrence, priority: tier }) =>
        tier === priority ? [occurrence.taskId] : [],
      ),
    ),
  ];

  return (
    reorder(ids, {
      item: taskId,
      zone: anchor.id,
      placement: anchor.after ? "after" : "before",
    }) !== ids
  );
}

export function positionChanges(
  tasks: ReadonlyArray<Task>,
  task: Task,
  anchor: { readonly id: string; readonly after: boolean } | null,
  move: Move,
): TaskOrder {
  const moved = move.assignees !== undefined || move.partsOfDay !== undefined;

  if (anchor === null || anchor.id === task.id) {
    return moved ? [{ id: task.id, version: task.version, position: task.position, ...move }] : [];
  }

  const ordered = [...tasks].sort(
    (a, b) => a.position - b.position || (a.id < b.id ? -1 : Number(a.id > b.id)),
  );

  const ids = ordered.map(({ id }) => id);

  const reordered = reorder(ids, {
    item: task.id,
    zone: anchor.id,
    placement: anchor.after ? "after" : "before",
  });

  const byId = new Map(ordered.map((item) => [item.id, item]));
  const anchorTask = byId.get(anchor.id);

  if (reordered === ids) {
    if (!moved) return [];

    const entry = { id: task.id, version: task.version, position: task.position, ...move };

    return anchorTask === undefined
      ? [entry]
      : [entry, { id: anchorTask.id, version: anchorTask.version, position: anchorTask.position }];
  }

  const hasTies = ordered.some(({ position }, index) => position === ordered[index - 1]?.position);

  return reordered.flatMap((id, index) => {
    const item = byId.get(id);

    if (item === undefined) return [];

    const position = hasTies ? index : (ordered[index]?.position ?? index);
    const entry = { id: item.id, version: item.version, position };

    if (id === task.id) return [{ ...entry, ...move }];

    return position === item.position && id !== anchor.id ? [] : [entry];
  });
}

/** Project the pending definition edit onto the loaded occurrences until the server refetches. */
export function projectMove(
  occurrences: ReadonlyArray<TaskOccurrence>,
  task: Task,
  move: Move,
  now: number,
  timeZone: string,
): ReadonlyArray<TaskOccurrence> {
  const { assignees, partsOfDay } = move;

  if (assignees === undefined && partsOfDay === undefined) return occurrences;

  const cycles = new Map<string, TaskOccurrence[]>();
  const other: TaskOccurrence[] = [];

  for (const item of occurrences) {
    if (item.taskId !== task.id) {
      other.push(item);
      continue;
    }

    const cycle = cycles.get(item.occurrenceKey) ?? [];
    cycle.push(item);
    cycles.set(item.occurrenceKey, cycle);
  }

  const members = assignees ?? task.assignees;

  const slots: ReadonlyArray<string | null> =
    task.completion === "each" && members.length > 0 ? members : [null];

  for (const cycle of cycles.values()) {
    const [first] = cycle;

    if (first === undefined) continue;

    const finished =
      Predicate.isTagged("AfterCompletion")(task.schedule) &&
      cycle.every(({ slots }) =>
        slots.every(({ status }) => status === "done" || status === "skipped"),
      );

    const parts = partsOfDay ?? cycle.map(({ partOfDay }) => partOfDay);

    for (const partOfDay of parts.length === 0 ? [null] : parts) {
      const previous = cycle.find((item) => item.partOfDay === partOfDay);
      const item = { ...first, ...previous, partOfDay, assignees: members };

      const status = incompleteStatus(
        item,
        Predicate.isTagged("Repeating")(task.schedule),
        now,
        timeZone,
      );

      const projectedSlots = slots.flatMap<TaskOccurrence["slots"][number]>((memberId) => {
        const slot = previous?.slots.find((slot) => slot.memberId === memberId);

        if (slot !== undefined) return [slot];

        return finished ? [] : [{ memberId, status, completedBy: null, at: null }];
      });

      if (projectedSlots.length === 0) continue;

      other.push({
        ...item,
        id: previous?.id ?? JSON.stringify([task.id, item.occurrenceKey, partOfDay ?? "-"]),
        completion: slots[0] === null ? "any" : task.completion,
        slots: projectedSlots,
      });
    }
  }

  return other;
}
