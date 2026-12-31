import { Card } from "#components/ui/card";
import { CheckRow } from "#components/ui/check-row";
import { Heading } from "#components/ui/heading";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { Button } from "#components/ui/button";
import { List } from "#components/ui/list-row";
import { Progress } from "#components/ui/progress";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import type { Member } from "@fridgedoor/domain/members";
import type { TaskCompletionTarget, TaskOccurrence } from "@fridgedoor/domain/tasks";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

type Slot = TaskOccurrence["slots"][number];

type Assignee = Pick<typeof Member.Type, "id" | "name">;

const savingLabel = "Saving…";

const slotLabels: Partial<Record<Slot["status"], string>> = {
  skipped: "Skipped",
  missed: "Missed",
  late: "Late",
};

const partLabels = { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } as const;

/**
 * Renders the completion slots supplied by Today, in caller order. Shared chores
 * count once and individual assignments count separately. Skipped and missed
 * slots remain in the total. Repeated slots use their first appearance.
 * Wall rows can display the assignee beside the title without reordering on completion.
 *
 * `onToggle` receives a completion target, the requested checked state and
 * the occurrence used to render the checkbox.
 * A null member identifies a shared slot. Pass updated occurrences to reflect
 * the result and use `isPending` to block another toggle while a write is active.
 */
export function ChoreProgressCard<M, O extends TaskOccurrence>(
  h: Html.H<M>,
  {
    occurrences,
    wall = false,
    members,
    onToggle,
    completionAction,
    isPending,
    readOnly,
    feedback,
    taskBoardHref,
    accessibleLabel = "Chores",
  }: {
    readonly occurrences: ReadonlyArray<O>;
    readonly wall?: boolean;
    readonly members: ReadonlyArray<Assignee>;
    readonly onToggle: (
      target: TaskCompletionTarget,
      checked: boolean,
      occurrence: O,
    ) => M | undefined;
    readonly completionAction?: (target: TaskCompletionTarget, occurrence: O) => string;
    readonly isPending?: (target: TaskCompletionTarget) => boolean;
    readonly readOnly?: (target: TaskCompletionTarget) => boolean;
    readonly feedback?: View.Children<M, never>;
    readonly taskBoardHref?: string | undefined;
    readonly accessibleLabel?: string | undefined;
  },
) {
  const reserved = (text: string | undefined, widest: string, announce = false) =>
    h.span.class("grid justify-items-end").children(
      h.span
        .class("invisible col-start-1 row-start-1")
        .attr("aria-hidden", "true")
        .children(text === widest ? undefined : widest),
      h.span
        .class("col-start-1 row-start-1")
        .attr("role", announce ? "status" : undefined)
        .children(text),
    );

  const names = new Map(members.map(({ id, name }) => [id, name]));
  const slots = new Map<string, { occurrence: O; slot: Slot }>();

  for (const occurrence of occurrences) {
    for (const slot of occurrence.slots) {
      const key = JSON.stringify([occurrence.id, slot.memberId]);

      if (!slots.has(key)) slots.set(key, { occurrence, slot });
    }
  }

  const ordered = Array.from(slots);

  const rows = ordered.map(([key, { occurrence, slot }]) => {
    const { taskId, occurrenceKey, partOfDay, title, assignees } = occurrence;
    const { memberId, status } = slot;
    const target = { taskId, occurrenceKey, partOfDay, memberId };

    const assigned =
      memberId === null
        ? assignees
            .map((id) => names.get(id))
            .filter((name) => name !== undefined)
            .join(", ")
        : (names.get(memberId) ?? `Assignee ${occurrence.slots.indexOf(slot) + 1}`);

    const part = partOfDay === null ? undefined : partLabels[partOfDay];
    const shared = memberId === null && assignees.length === 1 ? "Shared" : undefined;
    const metadata = [assigned, shared, part].filter(Boolean).join(" · ");
    const pending = isPending?.(target) ?? false;
    const disabled = status === "skipped" || status === "missed";
    const description = pending ? savingLabel : slotLabels[status];

    return CheckRow(h, {
      key,
      title,
      accessibleLabel:
        disabled || pending || !description
          ? undefined
          : [title, metadata, description].filter(Boolean).join(", "),
      detail: metadata || undefined,
      detailBeside: wall,
      checked: status === "done",
      loading: pending,
      disabled: disabled || readOnly?.(target),
      state: disabled && !pending ? description : undefined,
      stateTone: status === "missed" ? "warning" : "muted",
      trailing: disabled
        ? undefined
        : Text(h, {
            element: h.span.attr("aria-hidden", "true"),
            tone: !pending && status === "late" ? "warning" : "muted",
            size: "caption",
            strong: true,
            children: [reserved(description, savingLabel)],
          }),
      completionAction: completionAction?.(target, occurrence),
      onToggle: (checked) => onToggle(target, checked, occurrence),
    });
  });

  const total = rows.length;
  const done = ordered.filter(([, { slot }]) => slot.status === "done").length;
  const summary = `${done} of ${total} done`;

  const progress =
    total > 0 &&
    h.div.attr("aria-hidden", "true").children(
      Progress(h, {
        key: "chore-progress",
        label: "Chore progress",
        labelHidden: true,
        valueHidden: true,
        value: done,
        valueText: summary,
        max: total,
      }),
    );

  const heading = Row(h, {
    align: "baseline",
    justify: "between",
    gap: "small",
    children: [
      Heading(h, { level: 2, children: ["Chores"] }),
      Text(h, {
        element: h.span,
        size: "caption",
        tone: "muted",
        numbers: true,
        strong: true,
        children: [reserved(summary, `${total} of ${total} done`, true)],
      }),
    ],
  });

  return h.section.attr("aria-label", accessibleLabel).children(
    Card(h, {
      children: [
        Stack(h, {
          gap: "xsmall",
          children: [
            wall && progress ? Row(h, { grow: "last", children: [heading, progress] }) : heading,
            ...(feedback ?? []),
            !wall && progress,
            total === 0
              ? Text(h, { tone: "muted", children: ["No chores to show."] })
              : List(h, { children: rows }),
          ],
        }),
        taskBoardHref !== undefined &&
          Row(h, {
            children: [
              Button(h, {
                label: "Open task board",
                href: taskBoardHref,
                trailingIcon: chevronRight,
              }),
            ],
          }),
      ],
    }),
  );
}
