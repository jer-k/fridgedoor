import { Card } from "#components/ui/card";
import { LinkButton } from "#components/ui/link-button";
import type { Member } from "@fridgedoor/domain/members";
import type { TaskCompletionTarget, TaskOccurrence } from "@fridgedoor/domain/tasks";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Checkbox, Progress } from "effect/ui/kit";
import "./chore-progress-card.css";

type Slot = TaskOccurrence["slots"][number];

type Assignee = Pick<typeof Member.Type, "id" | "name">;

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
 * Set `unfinishedFirst` on the wall to list pending and late slots first,
 * keeping the caller's order within each group and completed slots available for undo.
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
    unfinishedFirst = false,
    members,
    onToggle,
    completionAction,
    isPending,
    readOnly,
    feedback,
    taskBoardHref,
  }: {
    readonly occurrences: ReadonlyArray<O>;
    readonly unfinishedFirst?: boolean;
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
  },
) {
  const names = new Map(members.map(({ id, name }) => [id, name]));
  const slots = new Map<string, { occurrence: O; slot: Slot }>();

  for (const occurrence of occurrences) {
    for (const slot of occurrence.slots) {
      const key = JSON.stringify([occurrence.id, slot.memberId]);

      if (!slots.has(key)) slots.set(key, { occurrence, slot });
    }
  }

  const ordered = Array.from(slots);

  if (unfinishedFirst) {
    const priority = ({ status }: Slot) => (status === "pending" || status === "late" ? 0 : 1);

    ordered.sort(([, a], [, b]) => priority(a.slot) - priority(b.slot));
  }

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
    const locked = pending || (readOnly?.(target) ?? false);
    const disabled = status === "skipped" || status === "missed";
    const description = pending ? "Saving…" : slotLabels[status];

    return h.li.key(key).children(
      Checkbox(h, {
        key: `chore-${key}`,
        props: { checked: status === "done", disabled, readOnly: locked },
        onEmit: { Toggled: ({ checked }) => onToggle(target, checked, occurrence) },
        view: (checkbox) =>
          checkbox
            .root(h.button.class("chore-progress-toggle"))
            .attrs({
              "aria-label": metadata === "" ? title : `${title}, ${metadata}`,
              "aria-description": description,
              "aria-disabled": locked ? "true" : undefined,
              "data-state": status,
              "data-pending": pending ? "" : undefined,
              "data-completion-action": completionAction?.(target, occurrence),
            })
            .children(
              checkbox.indicator(h.span.class("chore-progress-check")),
              h.span
                .class("chore-progress-chore")
                .children(
                  h.span.class("chore-progress-title").children(title),
                  metadata === "" ? null : h.span.class("chore-progress-detail").children(metadata),
                ),
              description === undefined
                ? null
                : h.span.class("chore-progress-detail chore-progress-state").children(description),
            ),
      }),
    );
  });

  const total = rows.length;
  const done = ordered.filter(([, { slot }]) => slot.status === "done").length;
  const summary = `${done} of ${total} done`;

  const link =
    taskBoardHref !== undefined &&
    h.div
      .class("chore-progress-link")
      .children(LinkButton(h, { label: "Open task board", href: taskBoardHref, variant: "quiet" }));

  const body = h.div.class("chore-progress-body").children(
    h.header
      .class("chore-progress-header")
      .children(
        h.h2.children("Chores"),
        h.span.class("chore-progress-count").attr("role", "status").children(summary),
      ),
    feedback,
    total === 0
      ? h.p.class("chore-progress-empty").children("No chores to show.")
      : [
          Progress(h, {
            key: "chore-progress",
            props: { value: done, max: total, valueText: summary },
            view: (progress) =>
              progress
                .root(h.div.class("chore-progress-track"))
                .children(
                  progress.label(h.span.attr("hidden", "")).children("Chore progress"),
                  progress.indicator(h.div.class("chore-progress-fill")),
                ),
          }),
          h.ul.key("chore-rows").class("chore-progress-list").attr("role", "list").children(rows),
        ],
    link,
  );

  const card = Card(h, { children: [body] });

  return h.section.class("chore-progress-card").attr("aria-label", "Chores").children(card);
}
