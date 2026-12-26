import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { ZoneReview } from "#domain/zone-review";
import { GetHouseholdTimeZone } from "#queries/household-time-zone";
import { FirstRun } from "#components/first-run";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { EmptyState } from "#components/ui/empty-state";
import { IconButton } from "#components/ui/icon-button";
import { Checkbox } from "#components/ui/checkbox";
import { ellipsis } from "#components/ui/icons/ellipsis";
import { Menu } from "#components/ui/menu";
import { chevronDown } from "#components/ui/icons/chevron-down";
import { x } from "#components/ui/icons/x";
import { PageHeader } from "#components/ui/page-header";
import { Tabs } from "#components/ui/tabs";
import { ListMembers } from "#queries/list-members";
import {
  GetTaskRoutine,
  ListTaskOccurrences,
  ListTasks,
  ListTaskViews,
  ReadTaskStreaks,
} from "#queries/task-board";
import { Command, Component, Mount, Subscription, UiSchema, type View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Menu as KitMenu } from "effect/ui/kit";
import { Placement } from "@fridgedoor/components/dnd";
import { DragArea } from "#components/drag-area";
import type { Member } from "@fridgedoor/domain/members";
import {
  Task,
  TaskCompletionTarget,
  TaskOccurrenceQuery,
  TaskOrder,
  TaskSlotStatus,
  type TaskOccurrence,
  TaskView,
  type VersionedTaskOccurrence,
} from "@fridgedoor/domain/tasks";
import { Clock, DateTime, Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { MembersApi, TasksApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import {
  boardRange,
  dayLabel,
  deadlineOf,
  incompleteStatus,
  localDay,
  nextBoardRefresh,
  taskClock,
} from "./board-time.ts";
import { AnimateSettling } from "./board-motion.ts";
import {
  DragSource,
  type DropTarget,
  dropPlacement,
  changesSectionOrder,
  positionChanges,
  projectMove,
  sectionMove,
} from "./board-order.ts";
import { groupBoard, type BoardRow, type Section, type Slot } from "./group-board.ts";
import { TrackOpenTabPress } from "./open-tab-press.ts";
import {
  CompletionWriteError,
  observeTaskCompletion,
  taskCompletionGuard,
  TaskCompletionObservation,
  writeTaskCompletion,
} from "./task-completion.ts";
import { DeleteTask, SaveTask, TaskEditorNoDeps } from "./task-editor.ts";
import { HoldTaskTitle } from "./task-hold.ts";
import { KeepTaskMenuFocus } from "./task-menu-focus.ts";
import { taskMenuTouchAttribute, TrackTaskMenuTouch } from "./task-menu-touch.ts";
import { TaskRoutineNoDeps, taskRoutineLayer } from "./task-routine.ts";
import { TaskStreakAudience, TaskStreaksNoDeps } from "./task-streaks.ts";
import { DeleteView, SaveView, TaskViewEditorNoDeps } from "./task-view-editor.ts";

const BoardEditor = UiSchema.TaggedEnum({
  NewTask: { position: Schema.Int },
  Task: { id: Task.fields.id },
  NewView: { position: Schema.Int },
  View: { id: TaskView.fields.id },
});

/** Where the open editor came from, so that focus can go back there or nearby. */
const EditorOpener = UiSchema.TaggedEnum({
  Add: { empty: Schema.Boolean },
  Task: {
    sectionId: Schema.String,
    rowId: Schema.String,
    taskId: Task.fields.id,
    following: Schema.Array(Schema.String),
  },
  Views: {},
});

const nextPosition = (items: ReadonlyArray<{ readonly position: number }>) =>
  items.reduce((next, { position }) => Math.max(next, position + 1), 0);

const WriteStatus = Schema.Literals(["done", "skipped", "undo"]);

const SlotAction = Schema.Struct({
  slotId: Schema.String,
  target: TaskCompletionTarget,
  slotMemberId: Schema.NullOr(Schema.String),
});

/** "Move up" or "Move down" on one row. */
const Step = Schema.Struct({
  viewId: Schema.String,
  sectionId: Schema.String,
  rowId: Schema.String,
  after: Schema.Boolean,
});

const TaskMenuTouch = Schema.Struct({
  viewId: Schema.String,
  sectionId: Schema.String,
  slot: SlotAction,
  action: Schema.Union([
    Schema.Struct({
      status: Schema.Literals(["skipped", "undo"]),
      label: Schema.String,
      observed: TaskCompletionObservation,
    }),
    Schema.Struct({ source: DragSource, sectionId: Schema.String }),
    Schema.Struct({ step: Step }),
  ]),
});

const readTaskMenuTouch = Schema.decodeUnknownOption(Schema.fromJsonString(TaskMenuTouch));

const CompletionPatch = Schema.Struct({
  ...SlotAction.fields,
  patchStatus: TaskSlotStatus,
  at: Schema.NullOr(Schema.String),
});

const MoveDestination = Schema.Struct({
  viewId: Schema.String,
  sectionId: Schema.String,
  title: Schema.NullOr(Schema.String),
  taskId: Schema.String,
  occurrenceKey: Schema.String,
});

const missingDestination = (title: string | null) =>
  `This chore can’t appear in ${title ?? "the destination"} in this view.`;

const completionErrors = {
  "time-zone-changed":
    "The household time zone changed. Review the refreshed board before trying again.",
  conflict:
    "The current task state conflicts with this change. Check its status before trying again.",
  unavailable: "Couldn’t confirm the change. Check its status before trying again.",
};

const TaskTab = Schema.Literals(["board", "routine", "streaks"]);

const tabLabels = {
  board: "Board",
  routine: "My routine",
  streaks: "Streaks",
} as const satisfies Record<typeof TaskTab.Type, string>;

export const TaskBoardMessage = UiSchema.TaggedEnum({
  DroppedTask: { item: Schema.String, zone: Schema.String, placement: Placement },
  PickedMove: { source: DragSource, sectionId: Schema.String },
  PickedStep: { step: Step },
  SavedTaskOrder: { destination: Schema.NullOr(MoveDestination) },
  RejectedTaskOrder: { reason: Schema.String },
  WaitedToSettle: { revision: Schema.Int },
  ClickedAddTask: { empty: Schema.Boolean },
  ClickedTaskTitle: { taskId: Task.fields.id, sectionId: Schema.String, rowId: Schema.String },
  RequestedOpenViewsMenu: {},
  RequestedCloseViewsMenu: {},
  ClickedAddView: {},
  ClickedEditView: { viewId: Schema.String },
  RequestedCloseTaskEditor: {},
  RequestedCloseTaskViewEditor: {},
  CreatedTaskViewEditor: { viewId: Schema.String },
  FoundMissingView: { viewId: Schema.String },
  PickedBoardView: { viewId: Schema.String },
  SelectedTaskTab: { tab: TaskTab },
  ChangedRoutinePending: { pending: Schema.Boolean, saved: Schema.Boolean },
  SupersededTabRequest: {},
  PressedOpenTab: {},
  RequestedOpenTaskMenu: { menuId: Schema.String },
  RequestedCloseTaskMenu: { menuId: Schema.String },
  PickedTaskMenuAction: {
    slot: SlotAction,
    status: WriteStatus,
    observed: TaskCompletionObservation,
  },
  ReleasedTaskMenuTouch: { choice: Schema.String },
  ClickedDoneToggle: {
    slot: SlotAction,
    pressed: Schema.Boolean,
    observed: TaskCompletionObservation,
  },
  SucceededWriteCompletion: { slotId: Schema.String },
  FailedWriteCompletion: { slotId: Schema.String, reason: CompletionWriteError },
  IgnoredPress: {},
  DismissedError: {},
  FailedBoardRead: {},
  ClickedRetry: {},
  ReceivedChange: {},
  ResumedBoard: {},
  ReadBoardClock: { now: Schema.Finite, timeZone: Schema.optional(Schema.String) },
});

export const TaskBoardEvents = UiSchema.TaggedEnum({
  RequestedView: { viewId: Schema.optional(Schema.String) },
});

const matchesTarget = (occurrence: TaskOccurrence, target: typeof TaskCompletionTarget.Type) =>
  occurrence.taskId === target.taskId &&
  occurrence.occurrenceKey === target.occurrenceKey &&
  occurrence.partOfDay === target.partOfDay;

/**
 * A stand-in for the server's finish time until it answers. It falls on the same side of the
 * deadline as the row the board showed, so a late task keeps its place from the tap.
 */
function finishedAt(occurrence: TaskOccurrence, late: boolean, now: number, timeZone: string) {
  const deadline = deadlineOf(occurrence, timeZone);
  let at = now;

  if (Number.isFinite(deadline)) at = late ? Math.max(now, deadline) : Math.min(now, deadline - 1);

  return DateTime.formatIso(DateTime.makeUnsafe(at));
}

const patchSlot = (
  occurrences: ReadonlyArray<TaskOccurrence>,
  { target, slotMemberId, patchStatus: status, at }: typeof CompletionPatch.Type,
) =>
  occurrences.map((occurrence) => {
    if (!matchesTarget(occurrence, target)) return occurrence;

    return {
      ...occurrence,
      slots: occurrence.slots.map((current) =>
        current.memberId === slotMemberId
          ? {
              ...current,
              status,
              at,
              completedBy:
                status === "done" || status === "skipped" ? (target.memberId ?? null) : null,
            }
          : current,
      ),
    };
  });

export class WriteCompletion extends Command.Service<WriteCompletion>()("tasks/WriteCompletion", {
  args: {
    ...CompletionPatch.fields,
    status: WriteStatus,
    timeZone: TaskOccurrenceQuery.fields.timeZone,
    observed: TaskCompletionObservation,
  },
  success: Schema.Void,
  error: CompletionWriteError,
  mode: "queue",
  group: ["slotId"],
  invalidates: () => [ListTaskOccurrences, ReadTaskStreaks],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ observed, ...args }) =>
          writeTaskCompletion(api, { ...args, guard: taskCompletionGuard(observed) }).pipe(
            Effect.timeoutOrElse({
              duration: "5 seconds",
              orElse: () => Effect.fail("unavailable" as const),
            }),
          ),
    ),
  );
}

export class WriteTaskOrder extends Command.Service<WriteTaskOrder>()("tasks/WriteTaskOrder", {
  args: { entries: TaskOrder },
  success: Schema.Void,
  error: Schema.String,
  invalidates: () => [ListTasks, ListTaskOccurrences],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ entries }) =>
          api.tasks.reorder({ payload: entries }).pipe(
            Effect.mapError((error) =>
              Predicate.isTagged("Conflict")(error) || Predicate.isTagged("NotFound")(error)
                ? "The board changed on another device. Try moving the chore again."
                : "Couldn’t move this chore. Try again.",
            ),
            Effect.timeoutOrElse({
              duration: "5 seconds",
              orElse: () => Effect.fail("Couldn’t move this chore. Try again."),
            }),
          ),
    ),
  );
}

export class RefreshBoard extends Command.Service<RefreshBoard>()("tasks/RefreshBoard", {
  args: { all: Schema.Boolean },
  invalidates: ({ all }) =>
    all
      ? [
          ListMembers,
          ListTaskViews,
          ListTasks,
          ListTaskOccurrences,
          GetTaskRoutine,
          ReadTaskStreaks,
        ]
      : [ListTaskOccurrences, GetTaskRoutine, ReadTaskStreaks],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class SampleBoardClock extends Command.Service<SampleBoardClock>()(
  "tasks/SampleBoardClock",
  {
    args: {},
    success: TaskBoardMessage,
  },
) {
  static readonly layer = this.toLayer(() =>
    Clock.currentTimeMillis.pipe(Effect.map((now) => TaskBoardMessage.ReadBoardClock({ now }))),
  );
}

const RefreshBoardTimeZone = Command.make("tasks/RefreshBoardTimeZone", {}, () =>
  GetHouseholdTimeZone.invalidate(),
);

const selectedView = (views: ReadonlyArray<TaskView>, viewId: string | undefined) =>
  views.find(({ id }) => id === viewId) ?? views[0];

const displayedBoardView = (
  result: AsyncResult.AsyncResult<ReadonlyArray<TaskView>, unknown>,
  viewId: string | undefined,
) => {
  const views = shownReadValue(result) ?? [];

  return viewId !== undefined && AsyncResult.isFailure(result)
    ? views.find(({ id }) => id === viewId)
    : selectedView(views, viewId);
};

const getValue = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined;

const onBoardReadChange = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
  AsyncResult.isFailure(result) ? TaskBoardMessage.FailedBoardRead() : undefined;

const editorItem = <A extends { readonly id: string }, E>(
  result: AsyncResult.AsyncResult<ReadonlyArray<A>, E>,
  id: string,
) =>
  shownReadValue(result)?.find((item) => item.id === id) ??
  (AsyncResult.isSuccess(result) ? "deleted" : "unavailable");

const Board = Html.component({
  name: "TaskBoard",
  props: Schema.Struct({
    viewId: Schema.optional(Schema.String),
    density: Schema.optional(Schema.Literal("wall")),
    timeZone: TaskOccurrenceQuery.fields.timeZone,
    live: Schema.Boolean,
    zoneReview: Schema.optional(ZoneReview),
    settingsHref: Schema.optional(Schema.String),
    initialTime: Schema.optional(Schema.Finite),
    initialError: Schema.optional(CompletionWriteError),
  }),
  model: Schema.Struct({
    live: Schema.Boolean,
    now: Schema.NullOr(Schema.Finite),
    sampledTimeZone: Schema.String,
    openMenu: Schema.NullOr(Schema.String),
    error: Schema.NullOr(CompletionWriteError),
    pendingWrites: Schema.Array(CompletionPatch),
    heldStatuses: Schema.Array(CompletionPatch),
    settleRevision: Schema.Int,
    animatedRevision: Schema.Int,
    pendingOrder: Schema.NullOr(TaskOrder),
    moveError: Schema.NullOr(Schema.String),
    announcement: Schema.String,
    step: Schema.NullOr(Step),
    queuedSteps: Schema.Array(Step),
    editor: Schema.NullOr(BoardEditor),
    editorOpen: Schema.Boolean,
    editorRevision: Schema.Int,
    opener: EditorOpener,
    viewsMenuOpen: Schema.Boolean,
    tab: TaskTab,
    routinePending: Schema.Boolean,
    requestedTab: Schema.NullOr(TaskTab),
  }),
  restore: false,
  message: TaskBoardMessage,
  events: TaskBoardEvents,
  queries: {
    members: { query: ListMembers, args: () => ({}), onChange: onBoardReadChange },
    views: { query: ListTaskViews, args: () => ({}), onChange: onBoardReadChange },
    tasks: { query: ListTasks, args: () => ({}), onChange: onBoardReadChange },
    occurrences: {
      query: ListTaskOccurrences,
      dropPrevious: true,
      onChange: onBoardReadChange,
      args: ({ model, props, queries }) => {
        const view = displayedBoardView(queries.views, props.viewId);

        if (
          model.now === null ||
          view === undefined ||
          (model.live && model.sampledTimeZone !== props.timeZone)
        )
          return undefined;
        const { from, to, timeZone } = boardRange(model.now, props.timeZone, view.range);

        return { from, to, timeZone };
      },
    },
  },
});

const writeSlot = Board.update("PickedTaskMenuAction", ($, { slot, status, observed }) => {
  const { timeZone } = $.props;
  const { slotId } = slot;
  const { now, pendingWrites } = $.model;

  if ($.model.pendingOrder !== null || pendingWrites.some((write) => write.slotId === slotId))
    return $.model;

  const occurrence = getValue($.queries.occurrences)?.find((occurrence) =>
    matchesTarget(occurrence, slot.target),
  );

  if (occurrence === undefined || now === null) return $.evolve({ openMenu: null });
  const schedule = getValue($.queries.tasks)?.find(({ id }) => id === occurrence.taskId)?.schedule;

  const patchStatus =
    status === "undo"
      ? incompleteStatus(occurrence, schedule?._tag === "Repeating", now, timeZone)
      : status;

  const previous = occurrence.slots.find(({ memberId }) => memberId === slot.slotMemberId);

  const late =
    previous?.status === "late" ||
    (previous?.status === "pending" && occurrence.day < localDay(now, timeZone));

  const patch: typeof CompletionPatch.Type = {
    ...slot,
    patchStatus,
    at: status === "undo" ? null : finishedAt(occurrence, late, now, timeZone),
  };

  const view = selectedView(getValue($.queries.views) ?? [], $.props.viewId);
  const { heldStatuses, settleRevision } = $.model;
  const settling = view?.settled === true && previous !== undefined;

  const held =
    settling && !heldStatuses.some((item) => item.slotId === slotId)
      ? [...heldStatuses, { ...slot, patchStatus: previous.status, at: previous.at }]
      : heldStatuses;

  return $.evolve({
    openMenu: null,
    error: null,
    moveError: null,
    pendingWrites: [...pendingWrites, patch],
    heldStatuses: held,
    settleRevision: settleRevision + Number(settling),
  }).run(
    WriteCompletion.make({ ...patch, status, timeZone, observed }).pipe(
      Command.match({
        onSuccess: () => TaskBoardMessage.SucceededWriteCompletion({ slotId }),
        onFailure: (reason) => TaskBoardMessage.FailedWriteCompletion({ slotId, reason }),
      }),
      Command.afterRefetch("5 seconds"),
    ),
  );
});

type BoardUpdate = Parameters<typeof writeSlot>[0];

const slotKey = (occurrence: TaskOccurrence, memberId: string | null) =>
  JSON.stringify([occurrence.id, memberId]);

const taskMenuId = (sectionId: string, slotId: string) => JSON.stringify([sectionId, slotId]);

function completionMenuItem(status: Slot["status"]) {
  switch (status) {
    case "missed":
      return undefined;
    case "done":
      return { value: "undo", label: "Undo" } as const;
    case "skipped":
      return { value: "undo", label: "Unskip" } as const;
    default:
      return { value: "skipped", label: "Skip" } as const;
  }
}

function readBoard(
  queries: BoardUpdate["queries"],
  props: BoardUpdate["props"],
  model: BoardUpdate["model"],
  valueOf = getValue,
) {
  const view = selectedView(valueOf(queries.views) ?? [], props.viewId);
  const tasks = valueOf(queries.tasks);
  const members = valueOf(queries.members);
  const items = valueOf(queries.occurrences);
  const { now, pendingOrder, pendingWrites, heldStatuses } = model;

  if (
    view === undefined ||
    tasks === undefined ||
    members === undefined ||
    items === undefined ||
    now === null
  )
    return null;

  const today = localDay(now, props.timeZone);
  const positions = new Map(tasks.map(({ id, position }) => [id, position]));
  let occurrences = pendingWrites.reduce(patchSlot, items);

  for (const entry of pendingOrder ?? []) {
    positions.set(entry.id, entry.position);
    const task = tasks.find(({ id }) => id === entry.id);

    if (task !== undefined) {
      occurrences = projectMove(occurrences, task, entry, now, props.timeZone);
    }
  }

  const held = new Map(heldStatuses.map(({ slotId, patchStatus }) => [slotId, patchStatus]));
  const { days } = boardRange(now, props.timeZone, view.range);

  const sections = groupBoard(view, occurrences, members, {
    today,
    days,
    positions,
    timeZone: props.timeZone,
    orderingStatus: (occurrence, slot) =>
      held.get(slotKey(occurrence, slot.memberId)) ?? slot.status,
  });

  return {
    sections,
    view,
    tasks,
    members,
    observedOccurrences: new Map(items.map((occurrence) => [occurrence.id, occurrence])),
    occurrences,
    today,
    days,
    now,
    timeZone: props.timeZone,
  };
}

type BoardState = NonNullable<ReturnType<typeof readBoard>>;

function rowSource(board: BoardState, source: typeof DragSource.Type) {
  if (board.view.id !== source.viewId || board.view.sort !== "manual") return null;

  const section = board.sections.find(({ id }) => id === source.sectionId);
  const row = section?.rows.find(({ occurrence }) => occurrence.id === source.rowId);
  const task = board.tasks.find(({ id }) => id === row?.occurrence.taskId);

  return section === undefined || row === undefined || task === undefined
    ? null
    : { section, row, task };
}

function planDrop(board: BoardState, source: typeof DragSource.Type, target: DropTarget) {
  const origin = rowSource(board, source);
  const destination = board.sections.find(({ id }) => id === target.sectionId);

  if (origin === null || destination === undefined) return null;

  const { section, row, task } = origin;

  if (task.version !== source.version) {
    return "The board changed on another device. Try moving the chore again.";
  }

  const move = sectionMove(task, board.view.groupBy, section, destination);

  if (Predicate.isString(move)) return move;

  if (source.sectionId === target.sectionId && target.rowId === source.rowId) return null;

  if (section.id === destination.id) {
    const placement = dropPlacement(destination, task.id, row.priority, target);

    return changesSectionOrder(section, task.id, row.priority, placement.anchor)
      ? { task, move, destination, occurrenceKey: null, ...placement }
      : null;
  }

  const { occurrenceKey } = row.occurrence;

  const cycle = board.occurrences.filter(
    (item) => item.taskId === task.id && item.occurrenceKey === occurrenceKey,
  );

  const projected = projectMove(cycle, task, move, board.now, board.timeZone);

  const preview = groupBoard(board.view, projected, board.members, {
    days: board.days,
    today: board.today,
    timeZone: board.timeZone,
    positions: new Map(),
  });

  const destinationRow = preview.find(({ id }) => id === destination.id)?.rows[0];

  if (destinationRow === undefined) {
    return missingDestination(destination.title);
  }

  return {
    task,
    move,
    destination,
    occurrenceKey,
    ...dropPlacement(destination, task.id, destinationRow.priority, target),
  };
}

/** The row "Move up" or "Move down" would swap with. A row never leaves its late or finished group. */
function neighborRow(rows: ReadonlyArray<BoardRow>, index: number, after: boolean) {
  const row = rows[index];

  if (row === undefined) return undefined;

  const fits = ({ occurrence, priority }: BoardRow) =>
    priority === row.priority && occurrence.taskId !== row.occurrence.taskId;

  return after ? rows.slice(index + 1).find(fits) : rows.slice(0, index).findLast(fits);
}

/** The drop that does one step, when its row still has a neighbor to trade places with. */
function stepDrop($: BoardUpdate, step: typeof Step.Type, model: BoardUpdate["model"]) {
  const board = readBoard($.queries, $.props, model);

  if (board?.view.id !== step.viewId) return undefined;

  const rows = board.sections.find(({ id }) => id === step.sectionId)?.rows ?? [];
  const index = rows.findIndex(({ occurrence }) => occurrence.id === step.rowId);
  const neighbor = neighborRow(rows, index, step.after);
  const task = board.tasks.find(({ id }) => id === rows[index]?.occurrence.taskId);

  if (neighbor === undefined || task === undefined) return undefined;

  return {
    source: {
      viewId: step.viewId,
      sectionId: step.sectionId,
      rowId: step.rowId,
      version: task.version,
    },
    target: { sectionId: step.sectionId, rowId: neighbor.occurrence.id, after: step.after },
  };
}

/** Whether a queued step would still save something. */
function canStep($: BoardUpdate, step: typeof Step.Type, model: BoardUpdate["model"]) {
  const drop = stepDrop($, step, model);
  const plan = drop === undefined ? null : planSave($, drop.source, drop.target, model);

  return plan !== null && !Predicate.isString(plan) && plan.entries.length > 0;
}

/** Saves one step, or queues it behind the move still being saved. */
function takeStep($: BoardUpdate, step: typeof Step.Type, model: BoardUpdate["model"]) {
  const closed = $.evolve({ openMenu: null });

  if (model.pendingOrder !== null) {
    return closed.evolve({ queuedSteps: [...model.queuedSteps, step] });
  }

  const drop = stepDrop($, step, model);

  if (drop === undefined) return closed;

  return saveDrop($, drop.source, drop.target, model).evolve({ step });
}

/** Where a stepped row ended up, as in "Walk the dog is 2 of 5 in Robin." */
function stepAnnouncement(board: BoardState | null, step: typeof Step.Type) {
  const section = board?.sections.find(({ id }) => id === step.sectionId);
  const rows = section?.rows ?? [];
  const index = rows.findIndex(({ occurrence }) => occurrence.id === step.rowId);
  const title = rows[index]?.occurrence.title;

  if (title === undefined) return "Chore moved.";

  const within = section?.title == null ? "" : ` in ${section.title}`;

  return `${title} is ${index + 1} of ${rows.length}${within}.`;
}

const writeOrder = Board.update("PickedMove", ($, message) => {
  const { source, sectionId } = message;
  const target = { sectionId, rowId: null, after: true };

  return saveDrop($, source, target);
});

/** Shows an editor, closing the menu. A new revision gives it a fresh draft. */
function openEditor(
  $: BoardUpdate,
  editor: typeof BoardEditor.Type,
  opener: typeof EditorOpener.Type,
) {
  return $.evolve({
    viewsMenuOpen: false,
    requestedTab: null,
    editor,
    editorOpen: true,
    editorRevision: $.model.editorRevision + 1,
    opener,
  });
}

/** What a drop would save, a reason it can't be saved, or null when there is nothing to do. */
function planSave(
  $: BoardUpdate,
  source: typeof DragSource.Type,
  target: DropTarget,
  model: BoardUpdate["model"],
) {
  if (model.pendingOrder !== null || model.pendingWrites.length > 0) return null;

  const board = readBoard($.queries, $.props, model);

  if (board === null) return null;

  const plan = planDrop(board, source, target);

  if (plan === null || Predicate.isString(plan)) return plan;

  return {
    ...plan,
    board,
    entries: positionChanges(board.tasks, plan.task, plan.anchor, plan.move),
  };
}

/** Saves a drop. `model` may be ahead of the current Model, and its queue of steps is kept. */
function saveDrop(
  $: BoardUpdate,
  source: typeof DragSource.Type,
  target: DropTarget,
  model = $.model,
) {
  const closed = $.evolve({
    openMenu: null,
    pendingOrder: model.pendingOrder,
    step: model.step,
    queuedSteps: model.queuedSteps,
  });

  const plan = planSave($, source, target, model);

  if (plan === null) return closed;

  if (Predicate.isString(plan)) return closed.evolve({ moveError: plan, announcement: "" });

  const { board, task, destination, occurrenceKey, entries } = plan;

  if (entries.length === 0) return closed.evolve({ announcement: "Order unchanged." });

  return closed
    .evolve({
      pendingOrder: entries,
      step: null,
      moveError: null,
      error: null,
      announcement: `Moving ${task.title}${destination.title === null ? "" : ` in ${destination.title}`}.`,
    })
    .run(
      WriteTaskOrder.make({ entries }).pipe(
        Command.match({
          onSuccess: () =>
            TaskBoardMessage.SavedTaskOrder({
              destination:
                occurrenceKey === null
                  ? null
                  : {
                      viewId: board.view.id,
                      sectionId: destination.id,
                      title: destination.title,
                      taskId: task.id,
                      occurrenceKey,
                    },
            }),
          onFailure: (reason) => TaskBoardMessage.RejectedTaskOrder({ reason }),
        }),
        Command.afterRefetch("5 seconds"),
      ),
    );
}

const pickTouchedItem = Board.update("ReleasedTaskMenuTouch", ($, { choice }) => {
  const picked = Option.getOrUndefined(readTaskMenuTouch(choice));

  if (picked === undefined || $.model.editorOpen) return $.model;

  const { viewId, sectionId, slot, action } = picked;

  if ($.model.openMenu !== taskMenuId(sectionId, slot.slotId)) return $.model;

  const board = readBoard($.queries, $.props, $.model);

  const row = board?.sections
    .find(({ id }) => id === sectionId)
    ?.rows.find(({ occurrence }) => slotKey(occurrence, slot.slotMemberId) === slot.slotId);

  const current = row?.slots.find(({ memberId }) => memberId === slot.slotMemberId);

  if (
    board?.view.id !== viewId ||
    row === undefined ||
    current === undefined ||
    !matchesTarget(row.occurrence, slot.target) ||
    (current.memberId ?? row.credit?.id ?? null) !== slot.target.memberId
  )
    return $.model;

  if ("step" in action) return takeStep($, action.step, $.model);

  if ("source" in action) {
    return writeOrder($, TaskBoardMessage.PickedMove(action));
  }

  const item = completionMenuItem(current.status);
  const actorId = current.memberId ?? row.credit?.id ?? null;

  const observed = observeTaskCompletion(
    board.observedOccurrences.get(row.occurrence.id),
    current.memberId,
    actorId === null ? null : board.members.find(({ id }) => id === actorId)?.version,
  );

  return item?.value === action.status &&
    item.label === action.label &&
    observed?.taskVersion === action.observed.taskVersion &&
    observed.slotVersion === action.observed.slotVersion &&
    observed.actorVersion === action.observed.actorVersion
    ? writeSlot(
        $,
        TaskBoardMessage.PickedTaskMenuAction({
          slot,
          status: action.status,
          observed: action.observed,
        }),
      )
    : $.model;
});

const readDragSource = Schema.decodeUnknownOption(Schema.fromJsonString(DragSource));

function dropTarget(zone: string, placement: typeof Placement.Type): DropTarget | null {
  if (placement === "inside") return { sectionId: zone, rowId: null, after: true };

  const target = Option.getOrUndefined(readDragSource(zone));

  return target === undefined
    ? null
    : { sectionId: target.sectionId, rowId: target.rowId, after: placement === "after" };
}

type BoardNode = View.Content<typeof TaskBoardMessage.Type>;

type DragParts = Component.Headless.Parts<typeof DragArea>;

type BoardHtml = Html.H<typeof TaskBoardMessage.Type>;

interface RowContext {
  readonly viewId: string;
  readonly sectionId: string;
  readonly byId: ReadonlyMap<string, typeof Member.Type>;
  readonly observedOccurrence: VersionedTaskOccurrence | undefined;
  readonly openMenu: string | null;
  readonly day: string | null;
  readonly busySlots: ReadonlySet<string>;
  readonly source: typeof DragSource.Type | null;
  readonly destinations: ReadonlyArray<Section>;
  /** Whether the row has another to trade places with, above and below. */
  readonly steps: { readonly up: boolean; readonly down: boolean };
  readonly dragArea?: DragParts | undefined;
  readonly landing?: DropTarget | null | undefined;
  readonly orderBusy: boolean;
  readonly readOnly: boolean;
}

const MemberDot = (h: BoardHtml, member: typeof Member.Type) =>
  h.span
    .attrs({ "aria-hidden": "true", "data-part": "task-member-dot" })
    .style({ color: member.colour });

const MemberName = (h: BoardHtml, member: typeof Member.Type) =>
  h.span.attr("data-part", "task-who").children(MemberDot(h, member), member.name);

const slotLabels: Partial<Record<Slot["status"], string>> = {
  skipped: "Skipped",
  missed: "Missed",
};

/** Who a shared task is for, or who finished it. A task with one owner names only someone else. */
const sharedWith = (current: Slot, { occurrence, credit }: BoardRow, { byId }: RowContext) => {
  const names = (ids: ReadonlyArray<string>, last: string) => {
    const known = ids.flatMap((id) => byId.get(id)?.name ?? []);

    return known.length < 2
      ? known.join("")
      : `${known.slice(0, -1).join(", ")} ${last} ${known.at(-1)}`;
  };

  if (current.memberId !== null) return null;

  const [owner, ...others] = occurrence.assignees;

  if (owner !== undefined && others.length === 0 && current.completedBy === owner) return null;

  if (owner !== undefined && others.length === 0 && current.completedBy === null) return null;

  if (current.status === "done") {
    const finisher = current.completedBy === null ? undefined : byId.get(current.completedBy);

    return finisher === undefined ? "Done" : `Done by ${finisher.name}`;
  }

  if (owner === undefined) return "Anyone";

  if (others.length === 0) return null;

  return credit === null
    ? names(occurrence.assignees, "or")
    : `With ${names(
        occurrence.assignees.filter((id) => id !== credit.id),
        "and",
      )}`;
};

/**
 * The one line under a title. The time and the status word are never cut; names give way. Ticking
 * a task swaps words here and never takes the line away or adds it.
 */
const SecondLine = (
  h: BoardHtml,
  row: BoardRow,
  context: RowContext,
  time: string | null,
): BoardNode | null => {
  const { occurrence, credit, slots } = row;
  const [only, ...others] = slots;
  const single = others.length === 0 ? only : undefined;
  const shared = single === undefined ? null : sharedWith(single, row, context);
  const doneBy = single?.status === "done" && shared !== null;
  let status = single === undefined ? undefined : slotLabels[single.status];

  if (row.late) status = "Late";
  else if (status === undefined && row.finishedLate && !doneBy) status = "Done";

  const ownerId =
    single?.memberId ?? (occurrence.assignees.length === 1 ? occurrence.assignees[0] : undefined);

  const owner =
    single === undefined || credit !== null || ownerId === undefined
      ? undefined
      : context.byId.get(ownerId);

  if (
    context.day === null &&
    time === null &&
    status === undefined &&
    shared === null &&
    owner === undefined
  )
    return null;

  return h.div.attr("data-part", "task-detail").children(
    context.day === null ? null : h.span.attr("data-part", "task-day").children(context.day),
    time === null ? null : h.span.attr("data-part", "task-time").children(time),
    status === undefined
      ? null
      : h.span
          .attrs({
            "data-part": "task-status",
            "data-task-marker": row.late ? "late" : undefined,
          })
          .children(status),
    owner === undefined ? null : MemberName(h, owner),
    shared === null ? null : h.span.attr("data-part", "task-who").children(shared),
  );
};

/** One person's part of a task that each of them does. */
const SlotDetails = (h: BoardHtml, current: Slot, { byId }: RowContext) => {
  const member = current.memberId === null ? undefined : byId.get(current.memberId);
  const status = slotLabels[current.status];

  return [
    member === undefined ? null : MemberName(h, member).key(member.id),
    status === undefined ? null : h.span.attr("data-part", "task-slot-status").children(status),
  ];
};

const stepFrom = (
  { viewId, sectionId, rowId }: typeof DragSource.Type,
  direction: "up" | "down",
) => ({ viewId, sectionId, rowId, after: direction === "down" });

const SlotControls = (h: BoardHtml, current: Slot, row: BoardRow, context: RowContext) => {
  const { viewId, sectionId, byId, openMenu, day, busySlots, source } = context;
  const { occurrence, credit } = row;
  const { title } = occurrence;
  const assigned = current.memberId === null ? undefined : byId.get(current.memberId);

  const member = assigned ?? credit;
  const memberSuffix = member == null ? "" : ` for ${member.name}`;
  let daySuffix = "";

  if (day !== null) daySuffix = day === "Today" ? " today" : ` on ${day}`;

  const label = `${title}${memberSuffix}${daySuffix}`;
  const slotId = slotKey(occurrence, current.memberId);
  const menuId = taskMenuId(sectionId, slotId);
  const menuOpen = openMenu === menuId;

  const slot = {
    slotId,
    slotMemberId: current.memberId,
    target: {
      taskId: occurrence.taskId,
      occurrenceKey: occurrence.occurrenceKey,
      partOfDay: occurrence.partOfDay,
      memberId: current.memberId ?? credit?.id ?? null,
    },
  };

  const observed = observeTaskCompletion(
    context.observedOccurrence,
    current.memberId,
    slot.target.memberId === null ? null : byId.get(slot.target.memberId)?.version,
  );

  const isDone = current.status === "done";
  const isSkipped = current.status === "skipped";
  const isMissed = current.status === "missed";

  const item = completionMenuItem(current.status);

  const completion =
    observed === undefined || item === undefined ? undefined : { ...item, observed };

  const moveItems = context.destinations.map(({ id, title }) => ({
    value: id,
    label: `Move to ${title}`,
    disabled: context.readOnly || context.orderBusy || busySlots.size > 0,
  }));

  const stepItems =
    source === null
      ? []
      : (["up", "down"] as const).map((value) => ({
          value,
          label: value === "up" ? "Move up" : "Move down",
          disabled: context.readOnly || busySlots.size > 0 || !context.steps[value],
        }));

  const menuItems = [
    ...(completion === undefined
      ? []
      : [{ ...completion, disabled: context.readOnly || context.orderBusy }]),
    ...stepItems,
    ...moveItems,
  ];

  return h.div
    .key(slotId)
    .attrs({
      "data-part": "task-slot",
      "data-state": current.status,
    })
    .children(
      row.slots.length > 1
        ? h.div
            .attrs({ "data-part": "task-detail", "data-slot-detail": "" })
            .children(SlotDetails(h, current, context))
        : null,
      h.div
        .attrs({
          "data-part": "task-box",
          "data-completion-action": JSON.stringify([menuId, slot.target, isDone, observed]),
        })
        .children(
          Checkbox(h, {
            key: menuId,
            label: isDone ? `Undo ${label}` : `Mark ${title} done${memberSuffix}${daySuffix}`,
            checked: isDone,
            disabled: context.readOnly || isSkipped || isMissed || observed === undefined,
            onToggle: () =>
              observed === undefined
                ? TaskBoardMessage.IgnoredPress()
                : TaskBoardMessage.ClickedDoneToggle({ slot, pressed: isDone, observed }),
          }),
        ),
      menuItems.length === 0
        ? null
        : KitMenu(h, {
            key: menuId,
            props: {
              open: menuOpen,
              items: menuItems,
              disabled: busySlots.has(slotId),
            },
            onEmit: {
              RequestedOpen: () => TaskBoardMessage.RequestedOpenTaskMenu({ menuId }),
              RequestedClose: () => TaskBoardMessage.RequestedCloseTaskMenu({ menuId }),
              Picked: ({ value }) => {
                if (context.readOnly) return undefined;

                if (value === "undo" || value === "skipped") {
                  return completion?.value === value
                    ? TaskBoardMessage.PickedTaskMenuAction({
                        slot,
                        status: value,
                        observed: completion.observed,
                      })
                    : undefined;
                }

                if (source === null) return undefined;

                return value === "up" || value === "down"
                  ? TaskBoardMessage.PickedStep({ step: stepFrom(source, value) })
                  : TaskBoardMessage.PickedMove({ source, sectionId: value });
              },
              Highlighted: () => undefined,
              RequestedQuery: () => undefined,
              Settled: () => undefined,
            },
            view: (menu) =>
              h.div.attr("data-part", "task-slot-menu").children(
                IconButton(h, {
                  label: `Actions for ${label}`,
                  icon: ellipsis,
                  variant: "quiet",
                  part: (element) => menu.trigger({ element }),
                }),
                menu.positioner(h.div.attr("data-part", "task-menu-positioner")).children(
                  menu
                    .popup(h.div)
                    .attr("data-part", "task-menu")
                    .children(
                      menuItems.map(({ value, label }) => {
                        let action;

                        if (value === completion?.value)
                          action = {
                            status: completion.value,
                            label,
                            observed: completion.observed,
                          };
                        else if (source !== null)
                          action =
                            value === "up" || value === "down"
                              ? { step: stepFrom(source, value) }
                              : { source, sectionId: value };

                        return menu
                          .item({ element: h.div.key(value), value })
                          .attr("data-part", "task-menu-item")
                          .attr(
                            taskMenuTouchAttribute,
                            menuOpen && action !== undefined
                              ? JSON.stringify({ viewId, sectionId, slot, action })
                              : undefined,
                          )
                          .children(label);
                      }),
                    ),
                ),
              ),
          }),
    );
};

/**
 * A dialog only returns focus to a control that was there while it was open. A
 * save or delete can replace that control as the editor closes, which leaves
 * focus on the page. The dialog may still hold focus at first, so wait for that
 * to end.
 */
const returnLostFocus = (header: HTMLElement, targetId: string) =>
  Effect.callback<void>((resume, signal) => {
    const doc = header.ownerDocument;

    const attempt = () => {
      if (signal.aborted) return;

      const active = doc.activeElement;

      if (active?.closest("[role=dialog], [role=alertdialog]")) return;

      if (header.isConnected && active === doc.body) {
        const target = doc.getElementById(targetId);

        if (target !== null && target.closest("[inert]") !== null) return;
        target?.focus();
      }

      observer.disconnect();
      resume(Effect.void);
    };

    const observer = new MutationObserver(attempt);

    observer.observe(doc, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["inert"],
    });
    signal.addEventListener("abort", () => observer.disconnect());
    queueMicrotask(attempt);
  });

/**
 * Reads the time between a new board's first render and the frame the browser shows, so the date is
 * there with the heading. The clock Subscription starts too late for that frame.
 */
export const ReadFirstBoardTime = Mount.make(
  "ReadFirstBoardTime",
  { beforeCommit: true },
  () => Clock.currentTimeMillis,
);

/** Mounted on the board's header, which outlasts every editor. */
export const ReturnEditorFocus = Mount.make(
  "ReturnEditorFocus",
  { args: { open: Schema.Boolean, targetId: Schema.NullOr(Schema.String) } },
  (header: HTMLDivElement, _, changes) =>
    changes.pipe(
      Stream.changesWith((previous, next) => previous.open === next.open),
      Stream.switchMap(({ open, targetId }) =>
        open || targetId === null
          ? Stream.empty
          : Stream.fromEffect(returnLostFocus(header, targetId)),
      ),
      Stream.runDrain,
      Effect.as(Component.noop),
    ),
);

const addTaskId = (h: BoardHtml) => h.id("add-task");

const addFirstTaskId = (h: BoardHtml) => h.id("add-first-task");

const titleId = (h: BoardHtml, sectionId: string, rowId: string) =>
  h.id(`task-title:${JSON.stringify([sectionId, rowId])}`);

/**
 * The control a closing editor returns focus to. A saved task's row may have
 * moved and a deleted task's row is gone, so it follows the board.
 */
function returnTargetId(h: BoardHtml, opener: typeof EditorOpener.Type, board: BoardState | null) {
  return EditorOpener.match(opener, {
    Views: () => undefined,
    Add: ({ empty }) => (empty && board?.tasks.length === 0 ? addFirstTaskId(h) : addTaskId(h)),
    Task: ({ sectionId, rowId, taskId, following }) => {
      if (board === null) return titleId(h, sectionId, rowId);

      const section = board.sections.find(({ id }) => id === sectionId);
      const rows = section?.rows ?? [];

      if (rows.some(({ occurrence }) => occurrence.id === rowId))
        return titleId(h, sectionId, rowId);

      const moved = [...(section === undefined ? [] : [section]), ...board.sections].flatMap(
        ({ id, rows }) =>
          rows.flatMap(({ occurrence }) =>
            occurrence.taskId === taskId ? [titleId(h, id, occurrence.id)] : [],
          ),
      )[0];

      if (moved !== undefined) return moved;

      const next = following.find((id) => rows.some(({ occurrence }) => occurrence.id === id));

      return next === undefined ? addTaskId(h) : titleId(h, sectionId, next);
    },
  });
}

const TaskRow = (h: BoardHtml, row: BoardRow, context: RowContext, timeZone: string): BoardNode => {
  const { occurrence, slots } = row;
  const { title, icon } = occurrence;
  const finished = slots.every(({ status }) => status === "done" || status === "skipped");
  const missed = slots.every(({ status }) => status === "missed");
  const multi = slots.length > 1;
  const { source, dragArea, landing } = context;
  const id = JSON.stringify(source);
  const marked = landing?.sectionId === context.sectionId && landing.rowId === occurrence.id;
  const item = h.li.key(occurrence.id);
  const { sectionId } = context;

  const rowElement =
    dragArea === undefined || source === null
      ? item
      : dragArea.zone(dragArea.item(item, id, { handle: true }), id, "vertical");

  const description =
    dragArea === undefined || source === null
      ? h.div
      : dragArea.handle(h.div, id).attr("data-task-handle", "");

  const time = taskClock(occurrence, timeZone);

  return rowElement
    .attrs({
      "data-part": "task-row",
      "data-task-row-id": occurrence.id,
      "data-multi-slot": multi ? "" : undefined,
      "data-task-drop": marked ? (landing.after ? "after" : "before") : undefined,
      "data-state": missed ? "missed" : finished ? "finished" : "open",
    })
    .children(
      description.attr("data-part", "task-description").children(
        h.button
          .id(titleId(h, sectionId, occurrence.id))
          .attrs({
            "data-part": "task-title",
            "aria-haspopup": "dialog",
            type: "button",
          })
          .on(
            "click",
            TaskBoardMessage.ClickedTaskTitle({
              taskId: occurrence.taskId,
              sectionId,
              rowId: occurrence.id,
            }),
          )
          .children(
            h.span
              .attr("data-part", "task-title-text")
              .children(
                icon === undefined
                  ? null
                  : h.span
                      .attrs({ "data-part": "task-icon", "aria-hidden": "true" })
                      .children(icon),
                title,
              ),
          ),
        SecondLine(h, row, context, time),
      ),
      h.div
        .attr("data-part", "task-slots")
        .children(slots.map((current) => SlotControls(h, current, row, context))),
    );
};

const boardBusy = (model: {
  readonly pendingWrites: ReadonlyArray<typeof CompletionPatch.Type>;
  readonly pendingOrder: typeof TaskOrder.Type | null;
  readonly routinePending: boolean;
}) => model.pendingWrites.length > 0 || model.pendingOrder !== null || model.routinePending;

export const TaskBoardNoDeps = Board.make({
  init: ({ props }) => ({
    live: props.live,
    now: props.initialTime ?? null,
    sampledTimeZone: props.timeZone,
    openMenu: null,
    error: props.initialError ?? null,
    pendingWrites: [],
    heldStatuses: [],
    settleRevision: 0,
    animatedRevision: 0,
    pendingOrder: null,
    moveError: null,
    announcement: "",
    step: null,
    queuedSteps: [],
    editor: null,
    editorOpen: false,
    editorRevision: 0,
    opener: EditorOpener.Views(),
    viewsMenuOpen: false,
    tab: "board",
    routinePending: false,
    requestedTab: null,
  }),
  update: {
    SelectedTaskTab: ($, { tab }) => {
      if ($.model.editorOpen) return $.model;

      return $.model.routinePending
        ? $.evolve({ requestedTab: tab })
        : $.evolve({ tab, openMenu: null, viewsMenuOpen: false });
    },
    ChangedRoutinePending: ($, { pending, saved }) => {
      const { requestedTab } = $.model;
      const settled = $.evolve({ routinePending: pending, requestedTab: null });

      return saved && requestedTab !== null
        ? settled.evolve({ tab: requestedTab, openMenu: null, viewsMenuOpen: false })
        : settled;
    },
    SupersededTabRequest: ($) => $.evolve({ requestedTab: null }),
    PressedOpenTab: ($) => $.evolve({ requestedTab: null }),
    DroppedTask: ($, { item, zone, placement }) => {
      const source = Option.getOrUndefined(readDragSource(item));
      const target = dropTarget(zone, placement);

      return source === undefined || target === null ? $.model : saveDrop($, source, target);
    },
    PickedMove: writeOrder,
    PickedStep: ($, { step }) => takeStep($, step, $.model),
    IgnoredPress: ($) => $.model,
    SavedTaskOrder: ($, { destination }) => {
      const saved = $.evolve({ pendingOrder: null });

      if (destination !== null) {
        const board = readBoard($.queries, $.props, { ...$.model, pendingOrder: null });

        if (board?.view.id === destination.viewId) {
          const section = board.sections.find(({ id }) => id === destination.sectionId);

          const landed = section?.rows.some(
            ({ occurrence }) =>
              occurrence.taskId === destination.taskId &&
              occurrence.occurrenceKey === destination.occurrenceKey,
          );

          if (!landed)
            return saved.evolve({
              step: null,
              queuedSteps: [],
              moveError: missingDestination(destination.title),
              announcement: "",
            });
        }
      }

      const model = { ...$.model, pendingOrder: null, step: null };

      const stepped = $.model.step;

      const announcement =
        stepped === null
          ? "Chore moved."
          : stepAnnouncement(
              readBoard($.queries, { ...$.props, viewId: stepped.viewId }, model),
              stepped,
            );

      const { queuedSteps } = $.model;
      const nextIndex = queuedSteps.findIndex((step) => canStep($, step, model));
      const next = queuedSteps[nextIndex];

      if (next === undefined) return saved.evolve({ announcement, step: null, queuedSteps: [] });

      return takeStep($, next, { ...model, queuedSteps: queuedSteps.slice(nextIndex + 1) });
    },
    RejectedTaskOrder: ($, { reason }) =>
      $.evolve({
        pendingOrder: null,
        step: null,
        queuedSteps: [],
        moveError: reason,
        announcement: "",
      }).run(RefreshBoard.make({ all: true })),
    WaitedToSettle: ($, { revision }) =>
      revision === $.model.settleRevision
        ? $.evolve({ heldStatuses: [], animatedRevision: revision })
        : $.model,
    ClickedAddTask: ($, { empty }) =>
      openEditor(
        $,
        BoardEditor.NewTask({ position: nextPosition(getValue($.queries.tasks) ?? []) }),
        EditorOpener.Add({ empty }),
      ),
    ClickedTaskTitle: ($, { taskId, sectionId, rowId }) => {
      const task = shownReadValue($.queries.tasks)?.find(({ id }) => id === taskId);

      if (task === undefined) return $.model;

      const board = readBoard($.queries, $.props, $.model, shownReadValue);
      const rows = board?.sections.find(({ id }) => id === sectionId)?.rows ?? [];
      const index = rows.findIndex(({ occurrence }) => occurrence.id === rowId);

      const following = rows
        .slice(index + 1)
        .filter(({ occurrence }) => occurrence.taskId !== taskId)
        .map(({ occurrence }) => occurrence.id);

      return openEditor(
        $,
        BoardEditor.Task({ id: task.id }),
        EditorOpener.Task({ sectionId, rowId, taskId, following }),
      );
    },
    RequestedOpenViewsMenu: ($) => $.evolve({ viewsMenuOpen: true }),
    RequestedCloseViewsMenu: ($) => $.evolve({ viewsMenuOpen: false }),
    ClickedAddView: ($) =>
      openEditor(
        $,
        BoardEditor.NewView({ position: nextPosition(getValue($.queries.views) ?? []) }),
        EditorOpener.Views(),
      ),
    ClickedEditView: ($, { viewId }) => {
      const view = getValue($.queries.views)?.find(({ id }) => id === viewId);

      return view === undefined
        ? $.model
        : openEditor($, BoardEditor.View({ id: view.id }), EditorOpener.Views());
    },
    RequestedCloseTaskEditor: ($) => $.evolve({ editorOpen: false }),
    RequestedCloseTaskViewEditor: ($) => $.evolve({ editorOpen: false }),
    CreatedTaskViewEditor: ($, { viewId }) =>
      $.evolve({ editorOpen: false }).emit(TaskBoardEvents.RequestedView({ viewId })),
    FoundMissingView: ($, { viewId }) => {
      const views = getValue($.queries.views);

      if ($.props.viewId !== viewId || views === undefined) return $.model;

      const fallback = selectedView(views, viewId);

      return fallback?.id === viewId
        ? $.model
        : $.emit(TaskBoardEvents.RequestedView({ viewId: fallback?.id }));
    },
    PickedBoardView: ($, { viewId }) =>
      $.evolve({ viewsMenuOpen: false, openMenu: null, heldStatuses: [] }).emit(
        TaskBoardEvents.RequestedView({ viewId }),
      ),
    RequestedOpenTaskMenu: ($, { menuId }) => $.evolve({ openMenu: menuId }),
    RequestedCloseTaskMenu: ($, { menuId }) =>
      $.model.openMenu === menuId ? $.evolve({ openMenu: null }) : $.model,
    PickedTaskMenuAction: writeSlot,
    ReleasedTaskMenuTouch: pickTouchedItem,
    ClickedDoneToggle: ($, { slot, pressed, observed }) =>
      writeSlot(
        $,
        TaskBoardMessage.PickedTaskMenuAction({
          slot,
          status: pressed ? "undo" : "done",
          observed,
        }),
      ),
    SucceededWriteCompletion: ($, { slotId }) =>
      $.evolve({ pendingWrites: $.model.pendingWrites.filter((write) => write.slotId !== slotId) }),
    FailedWriteCompletion: ($, { slotId, reason }) => {
      const failed = $.evolve({
        pendingWrites: $.model.pendingWrites.filter((write) => write.slotId !== slotId),
        error: reason,
        heldStatuses: $.model.heldStatuses.filter((write) => write.slotId !== slotId),
      });

      if (reason === "time-zone-changed")
        return failed.run(
          RefreshBoardTimeZone.make().pipe(Command.asNoop),
          RefreshBoard.make({ all: true }),
        );

      return failed.run(RefreshBoard.make({ all: true }));
    },
    DismissedError: ($) => $.evolve({ error: null, moveError: null }),
    FailedBoardRead: ($) => ($.model.openMenu === null ? $.model : $.evolve({ openMenu: null })),
    ClickedRetry: ($) => $.run(RefreshBoard.make({ all: true })),
    ReceivedChange: ($) => $.run(RefreshBoard.make({ all: true })),
    ResumedBoard: ($) => $.run(SampleBoardClock.make()),
    ReadBoardClock: ($, { now, timeZone }) => {
      const { timeZone: currentZone } = $.props;

      if (timeZone !== undefined && timeZone !== currentZone) return $.model;

      if ($.model.now === now && $.model.sampledTimeZone === currentZone) return $.model;

      const next = $.evolve({
        now,
        sampledTimeZone: currentZone,
        openMenu: $.model.sampledTimeZone === currentZone ? $.model.openMenu : null,
      });

      return $.model.now === null ? next : next.run(RefreshBoard.make({ all: false }));
    },
  },
  subscriptions: ({ model, props, queries }) => {
    const { viewId } = props;
    const views = getValue(queries.views);

    const missingView =
      viewId !== undefined && views !== undefined && selectedView(views, viewId)?.id !== viewId
        ? Subscription.make("missing-view", viewId, (viewId) =>
            Stream.make(TaskBoardMessage.FoundMissingView({ viewId })),
          )
        : null;

    const settle =
      model.heldStatuses.length === 0
        ? null
        : Subscription.make("settle", model.settleRevision, (revision) =>
            Stream.fromEffect(
              Effect.sleep("160 millis").pipe(
                Effect.as(TaskBoardMessage.WaitedToSettle({ revision })),
              ),
            ),
          );

    if (!model.live) return [missingView, settle];

    const wakeAt =
      model.now === null || model.sampledTimeZone !== props.timeZone
        ? null
        : nextBoardRefresh(model.now, props.timeZone, getValue(queries.occurrences) ?? []);

    return [
      missingView,
      settle,
      Subscription.make(
        "changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(TaskBoardMessage.ReceivedChange())),
      ),
      Subscription.make("clock", [wakeAt, props.timeZone] as const, ([wakeAt, timeZone]) =>
        Stream.fromEffect(
          Effect.gen(function* () {
            let now = yield* Clock.currentTimeMillis;

            while (wakeAt !== null && now < wakeAt) {
              yield* Effect.sleep(wakeAt - now);
              now = yield* Clock.currentTimeMillis;
            }

            return TaskBoardMessage.ReadBoardClock({ now, timeZone });
          }),
        ),
      ),
      HtmlSubscription.onVisibility((visible) =>
        visible ? TaskBoardMessage.ResumedBoard() : undefined,
      ),
      HtmlSubscription.onWindow("focus", TaskBoardMessage.ResumedBoard()),
    ];
  },
  view: (h, model) => {
    const { members, views, tasks, occurrences } = h.queries;
    const saved = shownReadValue(views) ?? [];
    const view = displayedBoardView(views, h.props.viewId);
    const { timeZone, density } = h.props;
    const boardNow = !model.live || model.sampledTimeZone === timeZone ? model.now : null;

    const range =
      model.now !== null && view !== undefined ? boardRange(model.now, timeZone, view.range) : null;

    const dateText =
      model.tab === "board" && range !== null
        ? range.days.map(dayLabel)
        : boardNow === null
          ? undefined
          : [dayLabel(localDay(boardNow, timeZone))];

    const boardReads: ReadonlyArray<AsyncResult.AsyncResult<unknown, unknown>> = [
      members,
      views,
      tasks,
      occurrences,
    ];

    const readOnly = boardReads.some((result) => !AsyncResult.isSuccess<unknown, unknown>(result));

    const requestedViewMissing = view === undefined && AsyncResult.isFailure(views);

    const renderBoard = () => {
      if (
        requestedViewMissing ||
        boardReads.some((result) => presentRead(result).state === "error")
      ) {
        const retry = Button(h, { label: "Retry", onPress: TaskBoardMessage.ClickedRetry() });

        return Alert(h, {
          tone: "warning",
          live: true,
          message: "The task board couldn’t load.",
          action: retry,
        });
      }

      if (shownReadValue(views)?.length === 0) return h.p("No saved task views.");

      if (range === null || boardNow === null)
        return h.p.attr("role", "status").children("Loading tasks…");

      const board = readBoard(h.queries, h.props, model, shownReadValue);

      if (board === null) return h.p.attr("role", "status").children("Loading tasks…");

      if (board.tasks.length === 0) {
        const addFirst = Button(h, {
          id: addFirstTaskId(h),
          label: "Add first task",
          variant: "primary",
          opensDialog: true,
          disabled: readOnly,
          onPress: TaskBoardMessage.ClickedAddTask({ empty: true }),
        });

        return EmptyState(h, {
          title: "Add your first task",
          message: "Start with a chore or routine you want the household to see.",
          action: addFirst,
        });
      }

      const { sections, today, view } = board;
      const byId = new Map(board.members.map((member) => [member.id, member]));
      const taskById = new Map(board.tasks.map((task) => [task.id, task]));
      const showRowDay = view.range === "week" && view.groupBy !== "due";
      const busySlots = new Set(model.pendingWrites.map(({ slotId }) => slotId));
      const manual = view.sort === "manual";

      const sourceFor = (sectionId: string, row: BoardRow) => {
        const task = taskById.get(row.occurrence.taskId);

        return manual && task !== undefined
          ? { viewId: view.id, sectionId, rowId: row.occurrence.id, version: task.version }
          : null;
      };

      const canMove = view.groupBy === "member" || view.groupBy === "partOfDay";
      const orderBusy = model.pendingOrder !== null;

      const layout = sections.flatMap(({ id, rows }) => [
        id,
        ...rows.map(({ occurrence, slots, late }) => JSON.stringify([occurrence.id, late, slots])),
      ]);

      const renderSections = (dragArea?: DragParts): ReturnType<BoardHtml["div"]["attr"]> => {
        const source = Option.getOrUndefined(readDragSource(dragArea?.dragging ?? ""));

        const hit =
          dragArea?.over == null ? null : dropTarget(dragArea.over.zone, dragArea.over.placement);

        const plan = source === undefined || hit === null ? null : planDrop(board, source, hit);
        const landing = Predicate.isString(plan) ? null : plan?.target;
        const columns = h.div.attrs({ "data-part": "task-sections", "data-layout": view.layout });

        return columns.children(
          sections.length === 0
            ? h.p("No tasks in this view.")
            : sections.map((section) => {
                const base = h.section.key(section.id);
                const zone = dragArea === undefined ? base : dragArea.zone(base, section.id);

                return zone
                  .attrs({
                    "data-part": "task-section",
                    "data-task-section-id": section.id,
                    "data-task-destination": landing?.sectionId === section.id ? "" : undefined,
                  })
                  .children(
                    section.title === null
                      ? null
                      : h.h2
                          .attr("data-part", "task-section-title")
                          .children(
                            section.member === undefined ? null : MemberDot(h, section.member),
                            section.title,
                          ),
                    section.rows.length === 0
                      ? h.p.attr("data-part", "task-empty").children("No tasks")
                      : h.ul.attr("data-part", "task-rows").children(
                          section.rows.map((row, index) =>
                            TaskRow(
                              h,
                              row,
                              {
                                viewId: view.id,
                                sectionId: section.id,
                                byId,
                                observedOccurrence: board.observedOccurrences.get(
                                  row.occurrence.id,
                                ),
                                busySlots,
                                dragArea,
                                landing,
                                openMenu: model.openMenu,
                                orderBusy,
                                readOnly,
                                source: sourceFor(section.id, row),
                                steps: {
                                  up: neighborRow(section.rows, index, false) !== undefined,
                                  down: neighborRow(section.rows, index, true) !== undefined,
                                },
                                destinations:
                                  manual && canMove
                                    ? sections.filter(({ id }) => id !== section.id)
                                    : [],
                                day: showRowDay
                                  ? row.occurrence.day === today
                                    ? "Today"
                                    : dayLabel(row.occurrence.day)
                                  : null,
                              },
                              timeZone,
                            ),
                          ),
                        ),
                  );
              }),
        );
      };

      const labels = Object.fromEntries(
        sections.flatMap<readonly [string, string]>((section) => [
          [section.id, section.title ?? "Tasks"],
          ...section.rows.map(
            (row) =>
              [
                JSON.stringify(sourceFor(section.id, row)),
                section.title === null
                  ? row.occurrence.title
                  : `${row.occurrence.title} in ${section.title}`,
              ] as const,
          ),
        ]),
      );

      const content: BoardNode = manual
        ? DragArea(h, {
            key: view.id,
            props: {
              labels,
              pressDelay: 450,
              keyboard: false,
              disabled: readOnly || orderBusy || busySlots.size > 0 || model.editorOpen,
            },
            onEmit: {
              Dropped: ({ item, zone, placement }) =>
                TaskBoardMessage.DroppedTask({ item, zone, placement }),
              PutBack: () => undefined,
            },
            view: (dragArea: DragParts): BoardNode =>
              dragArea
                .root(h.div.attr("data-task-dnd", ""))
                .children(
                  renderSections(dragArea),
                  dragArea.via === "pointer" && dragArea.dragging !== null
                    ? dragArea
                        .preview(h.div.attr("data-part", "task-drag-preview"))
                        .children(labels[dragArea.dragging])
                    : null,
                  dragArea.announcer(h.div.attr("data-part", "task-drag-announcement")),
                  dragArea.instructions(h.div.attr("data-part", "task-drag-instructions")),
                ),
          })
        : renderSections();

      const settling = view.settled
        ? h.div
            .onMount(
              AnimateSettling({ revision: model.animatedRevision, layout }).pipe(
                Mount.map(() => Component.noop),
              ),
            )
            .children(content)
        : content;

      return h.div
        .onMount(KeepTaskMenuFocus({}))
        .children(h.div.onMount(HoldTaskTitle({})).children(settling));
    };

    const memberList = shownReadValue(members) ?? [];
    const { editor, editorOpen, editorRevision, opener } = model;
    const editingTask = Predicate.isTagged("Task")(editor);
    const editingView = Predicate.isTagged("View")(editor);

    const returnTarget =
      editingTask || Predicate.isTagged("NewTask")(editor)
        ? (returnTargetId(h, opener, readBoard(h.queries, h.props, model, shownReadValue)) ?? null)
        : null;

    const taskEditor =
      (editingTask || Predicate.isTagged("NewTask")(editor)) && model.now !== null
        ? TaskEditorNoDeps(h, {
            key: `task-${editorRevision}`,
            props: {
              open: editorOpen,
              triggerId: returnTarget ?? undefined,
              task: editingTask ? editorItem(tasks, editor.id) : null,
              readOnly: editingTask && !AsyncResult.isSuccess(tasks),
              position: editingTask ? 0 : editor.position,
              members: memberList,
              today: localDay(model.now, timeZone),
              timeZone,
            },
            onEmit: { RequestedClose: () => TaskBoardMessage.RequestedCloseTaskEditor() },
          })
        : null;

    const viewEditor =
      editingView || Predicate.isTagged("NewView")(editor)
        ? TaskViewEditorNoDeps(h, {
            key: `view-${editorRevision}`,
            props: {
              open: editorOpen,
              view:
                editingView && !AsyncResult.isSuccess(views)
                  ? "unavailable"
                  : editingView
                    ? editorItem(views, editor.id)
                    : null,
              position: editingView ? 0 : editor.position,
              members: memberList,
            },
            onEmit: {
              RequestedClose: () => TaskBoardMessage.RequestedCloseTaskViewEditor(),
              Created: ({ viewId }) => TaskBoardMessage.CreatedTaskViewEditor({ viewId }),
              Deleted: () => TaskBoardMessage.RequestedCloseTaskViewEditor(),
            },
          })
        : null;

    const board = h.section
      .attrs({ "data-task-board": "", "data-density": density })
      .onMount(
        TrackTaskMenuTouch({}).pipe(
          Mount.map((choice) => TaskBoardMessage.ReleasedTaskMenuTouch({ choice })),
        ),
      );

    const busy = boardBusy(model);

    if (
      !busy &&
      !editorOpen &&
      h.props.settingsHref !== undefined &&
      shownReadValue(members)?.length === 0 &&
      shownReadValue(tasks)?.length === 0
    ) {
      const header = PageHeader(h, { title: "Tasks" });

      return board.children(
        reportReadOutage(h, [members, tasks]),
        h.div.attr("data-part", "task-header").children(header),
        FirstRun(h, { props: { settingsHref: h.props.settingsHref } }),
      );
    }

    const canEditViews = AsyncResult.isSuccess(views) && AsyncResult.isSuccess(members);

    const viewChoices = saved.map(({ id, name }) => ({
      key: `view:${id}`,
      label: name,
      onPress: TaskBoardMessage.PickedBoardView({ viewId: id }),
    }));

    const viewActions = [
      {
        key: "add",
        label: "Add view",
        disabled: !canEditViews,
        onPress: TaskBoardMessage.ClickedAddView(),
      },
      ...(view === undefined
        ? []
        : [
            {
              key: "edit",
              label: "Edit view",
              disabled: !canEditViews,
              onPress: TaskBoardMessage.ClickedEditView({ viewId: view.id }),
            },
          ]),
    ];

    const viewPicker = () =>
      h.div
        .class("task-view-picker")
        .attr("data-unnamed", AsyncResult.isInitial(views) ? "" : undefined)
        .children(
          Menu(h, {
            id: h.id("views"),
            open: model.viewsMenuOpen,
            onOpen: TaskBoardMessage.RequestedOpenViewsMenu(),
            onClose: TaskBoardMessage.RequestedCloseViewsMenu(),
            align: density === "wall" ? "end" : "start",
            trigger: (part) =>
              Button(h, {
                label: view?.name ?? "Board view",
                accessibleLabel: view === undefined ? undefined : `Board view: ${view.name}`,
                trailingIcon: chevronDown,
                disabled:
                  shownReadValue(views) === undefined || shownReadValue(members) === undefined,
                part,
              }),
            items: [
              ...(viewChoices.length === 0
                ? []
                : [
                    {
                      key: "views",
                      title: "Saved views",
                      titleHidden: true,
                      current: view === undefined ? null : `view:${view.id}`,
                      choices: viewChoices,
                    },
                  ]),
              ...viewActions,
            ],
          }),
        );

    const addTask = Button(h, {
      id: addTaskId(h),
      label: "Add task",
      variant: "primary",
      opensDialog: true,
      disabled:
        model.now === null || !AsyncResult.isSuccess(tasks) || !AsyncResult.isSuccess(members),
      onPress: TaskBoardMessage.ClickedAddTask({ empty: false }),
    });

    const header = PageHeader(h, {
      title: "Tasks",
      subtitle:
        dateText === undefined
          ? undefined
          : dateText.length === 1
            ? dateText[0]
            : `${dateText[0]} – ${dateText.at(-1)}`,
      actions: [addTask],
    });

    const renderStreaks = () => {
      if (presentRead(members).state !== "error")
        return TaskStreaksNoDeps(h, {
          props: {
            target: TaskStreakAudience.Household({ members: memberList }),
            day:
              boardNow === null || shownReadValue(members) === undefined
                ? null
                : localDay(boardNow, timeZone),
            timeZone,
            zoneVersion: h.props.zoneReview?.version,
            density,
          },
        });

      const retry = Button(h, { label: "Retry", onPress: TaskBoardMessage.ClickedRetry() });

      return Alert(h, {
        tone: "warning",
        live: true,
        message: "Couldn’t load household members.",
        action: retry,
      });
    };

    const renderPanel = (tab: typeof TaskTab.Type) =>
      h.div.class("task-panel").children(
        tab === "board" && renderBoard(),
        tab === "routine" &&
          TaskRoutineNoDeps(h, {
            props: {
              zoneReview: h.props.zoneReview,
              now: boardNow,
              timeZone,
              density,
              opening: model.requestedTab === null ? undefined : tabLabels[model.requestedTab],
            },
            onEmit: {
              ChangedPending: ({ pending, saved }) =>
                TaskBoardMessage.ChangedRoutinePending({ pending, saved }),
              SupersededTabRequest: () => TaskBoardMessage.SupersededTabRequest(),
            },
          }),
        tab === "streaks" &&
          h.div
            .attrs({ role: "group", "aria-label": "Household streaks", tabindex: "-1" })
            .onMount(
              KeepPanelFocus({
                controls: presentRead(members).state === "error" ? ["retry"] : [],
              }),
            )
            .children(renderStreaks()),
      );

    const tabs = Tabs(h, {
      key: "task-tabs",
      label: "Tasks",
      value: model.tab,
      onSelect: (tab) => TaskBoardMessage.SelectedTaskTab({ tab }),
      tabs: TaskTab.literals.map((value) => ({
        value,
        label: tabLabels[value],
        disabled: editorOpen && model.tab !== value,
      })),
      action: model.tab === "board" ? viewPicker() : null,
      panel: renderPanel,
    });

    const failure =
      model.moveError ?? (model.error === null ? null : completionErrors[model.error]);

    const dismiss = IconButton(h, {
      label: "Dismiss error",
      icon: x,
      onPress: TaskBoardMessage.DismissedError(),
    });

    const failureAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: failure ?? undefined,
      action: dismiss,
    });

    return board.attr("aria-busy", busy ? "true" : undefined).children(
      reportReadOutage(
        h,
        model.tab === "board"
          ? boardReads.every((result) => shownReadValue<unknown>(result) !== undefined)
            ? boardReads
            : [views]
          : [members],
        true,
      ),
      h.div
        .attr("data-part", "task-header")
        .onMount(
          ReturnEditorFocus({ open: editorOpen, targetId: returnTarget }).pipe(
            Mount.map(() => Component.noop),
          ),
        )
        .children(
          header,
          model.live && model.now === null
            ? h.span
                .key("first-time")
                .attr("hidden", "")
                .onMount(
                  ReadFirstBoardTime().pipe(
                    Mount.map((now) => TaskBoardMessage.ReadBoardClock({ now })),
                  ),
                )
            : null,
        ),
      h.props.settingsHref !== undefined &&
        memberList.length === 0 &&
        AsyncResult.isSuccess(members)
        ? FirstRun(h, { props: { settingsHref: h.props.settingsHref } })
        : null,
      taskEditor,
      viewEditor,
      h.div
        .onMount(TrackOpenTabPress().pipe(Mount.map(() => TaskBoardMessage.PressedOpenTab())))
        .children(tabs),
      h.span
        .attrs({
          "data-part": "task-announcement",
          role: "status",
          "aria-live": "polite",
          "aria-atomic": "true",
        })
        .children(model.announcement),
      h.div
        .attr("data-part", "task-toast")
        .attr("data-empty", failure === null ? "" : undefined)
        .children(failureAlert),
    );
  },
});

export const TaskBoard = TaskBoardNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListMembers.layer,
      ListTaskViews.layer,
      ListTasks.layer,
      ListTaskOccurrences.layer,
      WriteCompletion.layer,
      WriteTaskOrder.layer,
      SaveTask.layer,
      DeleteTask.layer,
      SaveView.layer,
      DeleteView.layer,
      RefreshBoard.layer,
      SampleBoardClock.layer,
      taskRoutineLayer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide([MembersApi.layer, TasksApi.layer])),
  ),
);
