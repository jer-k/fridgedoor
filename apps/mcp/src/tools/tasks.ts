import { area } from "../endpoint-tool.ts";

const task = area("tasks");

const view = area("taskViews");

const recognition = area("taskRecognition");

const boardTimeZone =
  "Use the zone from household_time_zone_get. If it returns null, use the chosen device zone.";

const guard = {
  guard:
    "Optional observed task, slot and actor guard. Reuse its operation ID and original arguments on retry.",
};

export const taskTools = [
  task("list", "tasks_list", {
    description: "List chore definitions, schedules, assignees and revisions.",
    output: "tasks",
  }),
  task("get", "tasks_get", { description: "Read a chore definition and its current revision." }),
  task("create", "tasks_create", {
    description:
      "Create a chore with a client-generated ID, local schedule, assignees and completion rule.",
  }),
  task("update", "tasks_update", {
    description:
      "Replace a chore definition using its latest revision. Schedule changes may affect existing occurrences.",
    destructive: true,
  }),
  task("remove", "tasks_delete", {
    description:
      "Delete a chore using its current revision. This removes its earned stars and can leave a shortfall. Approve or decline each pending chore bonus with explicit confirmation before removing the chore.",
  }),
  task("reorder", "tasks_reorder", {
    description:
      "Change chore positions, assignees or day parts in one operation using each chore's revision.",
    payloadField: "order",
    fields: { order: "List of task IDs, observed revisions and new numeric positions." },
    destructive: true,
  }),
  task("occurrences", "tasks_occurrences", {
    description:
      "Expand chores in a half-open instant range on the board. Unfinished one-offs and current after-completion cycles can carry forward.",
    fields: {
      from: "Inclusive start instant with explicit offset.",
      to: "Exclusive end instant with explicit offset.",
      timeZone: boardTimeZone,
      members: "Optional member filter of up to 200 IDs.",
      projection:
        "Use calendar with local midnight bounds in timeZone for chores by due date, including completed slots. A range containing now also returns earlier unfinished or finished-today slots with their original day. Omit for the task board.",
    },
    output: "occurrences",
  }),
  task("routine", "tasks_routine", {
    description:
      "Read a member's routine for one local date, including steps and the current completion guards.",
    fields: { timeZone: boardTimeZone },
  }),
  task("streaks", "tasks_streaks", {
    description:
      "Read current and best personal chore streaks and whether today qualified. One or more personal Done completions qualify their recorded day, including completions without stars.",
    fields: {
      timeZone: boardTimeZone,
      memberId: "Optional member ID from members_list. Omit for all current household members.",
    },
  }),
  task("complete", "tasks_complete", {
    description:
      "Mark an occurrence slot done or skipped using the board time zone. Use the occurrence key and slot from a current board read. Skipping a starred completion removes its star.",
    fields: {
      ...guard,
      timeZone: boardTimeZone,
      partOfDay: "Slot's part of day, or null for an anytime slot.",
    },
    destructive: true,
  }),
  task("undo", "tasks_undo", {
    description:
      "Undo an occurrence slot in the board time zone. This removes any star earned for the completion. An after-completion cycle cannot be undone once a later cycle has activity.",
    fields: {
      ...guard,
      timeZone: boardTimeZone,
      partOfDay: "Slot's part of day. Omit it for an anytime slot.",
    },
    conflictAdvice:
      "Refresh the chore and slot. If a later after-completion cycle has activity, the earlier cycle cannot be undone.",
  }),
  view("list", "task_views_list", {
    description: "List saved task board filters and their revisions.",
    output: "views",
  }),
  view("create", "task_views_create", {
    description: "Save a task board view with a client-generated ID.",
  }),
  view("update", "task_views_update", {
    description: "Replace a saved task board view using its current revision.",
  }),
  view("remove", "task_views_delete", {
    description: "Delete a custom task board view using its current revision.",
  }),
  recognition("list", "task_recognition_list", {
    description: "Read completion recognition, optionally filtered by task or member.",
    output: "recognition",
  }),
  recognition("set", "task_recognition_set", {
    description:
      "Set recognition for an existing completed slot using the completion and recognition revisions.",
    idempotent: true,
    destructive: true,
  }),
];
