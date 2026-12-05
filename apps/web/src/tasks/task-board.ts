import { FirstRun } from "#components/first-run";
import { ListMembers } from "#queries/list-members";
import { ListTaskOccurrences, ListTasks, ListTaskViews } from "#queries/task-board";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { Menu, Tabs } from "effect/ui/kit";
import type { Member } from "@fridgedoor/domain/calendar";
import {
  Task,
  TaskCompletionTarget,
  TaskOccurrenceQuery,
  TaskSlotStatus,
  type TaskOccurrence,
  TaskView,
} from "@fridgedoor/domain/tasks";
import { Clock, Effect, Layer, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Api } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import {
  boardRange,
  dayLabel,
  incompleteStatus,
  localDay,
  nextBoardRefresh,
} from "./board-time.ts";
import { groupBoard, type BoardRow, type Slot } from "./group-board.ts";
import { DeleteTask, SaveTask, TaskEditorNoDeps } from "./task-editor.ts";
import { DeleteView, SaveView, TaskViewEditorNoDeps } from "./task-view-editor.ts";

const BoardEditor = UiSchema.TaggedEnum({
  NewTask: { position: Schema.Int },
  Task: { id: Task.fields.id },
  NewView: { position: Schema.Int },
  View: { id: TaskView.fields.id },
});

const nextPosition = (items: ReadonlyArray<{ readonly position: number }>) =>
  items.reduce((next, { position }) => Math.max(next, position + 1), 0);

const WriteStatus = Schema.Literals(["done", "skipped", "undo"]);

const WriteError = Schema.Literals(["conflict", "unavailable"]);

const SlotAction = Schema.Struct({
  slotId: Schema.String,
  target: TaskCompletionTarget,
  slotMemberId: Schema.NullOr(Schema.String),
});

const CompletionPatch = Schema.Struct({
  ...SlotAction.fields,
  patchStatus: TaskSlotStatus,
});

export const TaskBoardMessage = UiSchema.TaggedEnum({
  ClickedAddTask: {},
  ClickedTaskTitle: { taskId: Schema.String },
  RequestedOpenViewsMenu: {},
  RequestedCloseViewsMenu: {},
  ClickedAddView: {},
  ClickedEditView: { viewId: Schema.String },
  RequestedCloseTaskEditor: {},
  RequestedCloseTaskViewEditor: {},
  CreatedTaskViewEditor: { viewId: Schema.String },
  FoundMissingView: { viewId: Schema.String },
  SelectedViewTabs: { viewId: Schema.String },
  RequestedOpenTaskMenu: { menuId: Schema.String },
  RequestedCloseTaskMenu: { menuId: Schema.String },
  PickedTaskMenuAction: { slot: SlotAction, status: WriteStatus },
  ClickedDoneToggle: { slot: SlotAction, pressed: Schema.Boolean },
  SucceededWriteCompletion: { slotId: Schema.String },
  FailedWriteCompletion: { slotId: Schema.String, reason: WriteError },
  DismissedError: {},
  ClickedRetry: {},
  ReceivedChange: {},
  ResumedBoard: {},
  ReadBoardClock: { now: Schema.Finite },
});

export const TaskBoardEvents = UiSchema.TaggedEnum({
  RequestedView: { viewId: Schema.optional(Schema.String) },
});

const matchesTarget = (occurrence: TaskOccurrence, target: typeof TaskCompletionTarget.Type) =>
  occurrence.taskId === target.taskId &&
  occurrence.occurrenceKey === target.occurrenceKey &&
  occurrence.partOfDay === target.partOfDay;

const patchSlot = (
  occurrences: ReadonlyArray<TaskOccurrence>,
  { target, slotMemberId, patchStatus: status }: typeof CompletionPatch.Type,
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
              at: null,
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
  },
  success: Schema.Void,
  error: WriteError,
  mode: "queue",
  group: ["slotId"],
  invalidates: () => [ListTaskOccurrences],
}) {
  static readonly layer = this.toLayer(
    Effect.map(Api, (api) => ({ target, status, timeZone }) => {
      const { partOfDay, memberId, taskId, occurrenceKey } = target;
      const query = { timeZone, taskId, occurrenceKey };

      const undoQuery = Object.assign(
        query,
        partOfDay === null ? undefined : { partOfDay },
        memberId == null ? undefined : { memberId },
      );

      const write =
        status === "undo"
          ? api.tasks.undo({ query: undoQuery })
          : api.tasks.complete({ query: { timeZone }, payload: { ...target, status } });

      return write.pipe(
        Effect.asVoid,
        Effect.mapError((error) =>
          Predicate.isTagged("Conflict")(error) ? ("conflict" as const) : ("unavailable" as const),
        ),
      );
    }),
  );
}

export class RefreshBoard extends Command.Service<RefreshBoard>()("tasks/RefreshBoard", {
  args: { all: Schema.Boolean },
  invalidates: ({ all }) =>
    all ? [ListMembers, ListTaskViews, ListTasks, ListTaskOccurrences] : [ListTaskOccurrences],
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

const selectedView = (views: ReadonlyArray<TaskView>, viewId: string | undefined) =>
  views.find(({ id }) => id === viewId) ?? views[0];

const getValue = <A, E>(result: AsyncResult.AsyncResult<A, E>) =>
  AsyncResult.isSuccess(result) ? result.value : undefined;

const editorItem = <A extends { readonly id: string }, E>(
  result: AsyncResult.AsyncResult<ReadonlyArray<A>, E>,
  id: string,
) =>
  AsyncResult.isSuccess(result)
    ? (result.value.find((item) => item.id === id) ?? "deleted")
    : "unavailable";

const Board = Html.component({
  name: "TaskBoard",
  props: Schema.Struct({
    viewId: Schema.optional(Schema.String),
    density: Schema.optional(Schema.Literal("wall")),
    timeZone: TaskOccurrenceQuery.fields.timeZone,
    live: Schema.Boolean,
    settingsHref: Schema.optional(Schema.String),
    initialTime: Schema.optional(Schema.Finite),
    initialError: Schema.optional(WriteError),
  }),
  model: Schema.Struct({
    live: Schema.Boolean,
    now: Schema.NullOr(Schema.Finite),
    openMenu: Schema.NullOr(Schema.String),
    error: Schema.NullOr(WriteError),
    pendingWrites: Schema.Array(CompletionPatch),
    editor: Schema.NullOr(BoardEditor),
    viewsMenuOpen: Schema.Boolean,
  }),
  restore: false,
  message: TaskBoardMessage,
  events: TaskBoardEvents,
  queries: {
    members: { query: ListMembers, args: () => ({}) },
    views: { query: ListTaskViews, args: () => ({}) },
    tasks: { query: ListTasks, args: () => ({}) },
    occurrences: {
      query: ListTaskOccurrences,
      dropPrevious: true,
      args: ({ model, props, queries }) => {
        const view = selectedView(getValue(queries.views) ?? [], props.viewId);

        if (model.now === null || view === undefined) return undefined;
        const { from, to, timeZone } = boardRange(model.now, props.timeZone, view.range);

        return { from, to, timeZone };
      },
    },
  },
});

const writeSlot = Board.update("PickedTaskMenuAction", ($, { slot, status }) => {
  const { timeZone } = $.props;
  const { slotId } = slot;
  const { now, pendingWrites } = $.model;

  if (pendingWrites.some((write) => write.slotId === slotId)) return $.model;

  const occurrence = getValue($.queries.occurrences)?.find((occurrence) =>
    matchesTarget(occurrence, slot.target),
  );

  if (occurrence === undefined || now === null) return $.evolve({ openMenu: null });
  const schedule = getValue($.queries.tasks)?.find(({ id }) => id === occurrence.taskId)?.schedule;

  const patchStatus =
    status === "undo"
      ? incompleteStatus(occurrence, schedule?._tag === "Repeating", now, timeZone)
      : status;

  const patch: typeof CompletionPatch.Type = { ...slot, patchStatus };

  return $.evolve({ openMenu: null, error: null, pendingWrites: [...pendingWrites, patch] }).run(
    WriteCompletion.make({ ...patch, status, timeZone }).pipe(
      Command.match({
        onSuccess: () => TaskBoardMessage.SucceededWriteCompletion({ slotId }),
        onFailure: (reason) => TaskBoardMessage.FailedWriteCompletion({ slotId, reason }),
      }),
      Command.afterRefetch("5 seconds"),
    ),
  );
});

type BoardHtml = Html.H<typeof TaskBoardMessage.Type>;

interface RowContext {
  readonly sectionId: string;
  readonly layout: TaskView["layout"];
  readonly byId: ReadonlyMap<string, typeof Member.Type>;
  readonly openMenu: string | null;
  readonly day: string | null;
  readonly busySlots: ReadonlySet<string>;
}

const MemberDot = (h: BoardHtml, member: typeof Member.Type) =>
  h.span
    .attrs({ "aria-hidden": "true", "data-part": "task-member-dot" })
    .style({ color: member.colour });

const MemberChip = (h: BoardHtml, member: typeof Member.Type) =>
  h.span.attr("data-part", "task-member-chip").children(MemberDot(h, member), member.name);

const slotLabels: Partial<Record<Slot["status"], string>> = {
  skipped: "Skipped",
  missed: "Missed",
};

const SlotDetails = (h: BoardHtml, current: Slot, row: BoardRow, { byId }: RowContext) => {
  const { occurrence, credit } = row;
  const memberIds = current.memberId === null ? occurrence.assignees : [current.memberId];
  const status = slotLabels[current.status];

  const completedBy =
    current.status === "done" && current.memberId === null && current.completedBy !== null
      ? byId.get(current.completedBy)
      : undefined;

  return [
    ...(credit === null
      ? memberIds.flatMap((id) => {
          const member = byId.get(id);

          return member === undefined ? [] : [MemberChip(h, member).key(id)];
        })
      : []),
    completedBy === undefined
      ? null
      : h.span.attr("data-part", "task-slot-status").children(`Done by ${completedBy.name}`),
    status === undefined ? null : h.span.attr("data-part", "task-slot-status").children(status),
  ];
};

const SlotControls = (
  h: BoardHtml,
  current: Slot,
  row: BoardRow,
  context: RowContext,
  inline: boolean,
) => {
  const { sectionId, byId, openMenu, day, busySlots } = context;
  const { occurrence, credit } = row;
  const { title } = occurrence;
  const assigned = current.memberId === null ? undefined : byId.get(current.memberId);

  const member = assigned ?? credit;
  const memberSuffix = member == null ? "" : ` for ${member.name}`;
  let daySuffix = "";

  if (day !== null) daySuffix = day === "Today" ? " today" : ` on ${day}`;

  const label = `${title}${memberSuffix}${daySuffix}`;
  const slotId = JSON.stringify([occurrence.id, current.memberId]);
  const menuId = JSON.stringify([sectionId, slotId]);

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

  const isDone = current.status === "done";
  const isSkipped = current.status === "skipped";
  const isMissed = current.status === "missed";
  const busy = busySlots.has(slotId);

  const menuItems = isDone
    ? [{ value: "undo", label: "Undo" }]
    : isSkipped
      ? [{ value: "undo", label: "Unskip" }]
      : [{ value: "skipped", label: "Skip" }];

  return h.div
    .key(slotId)
    .attrs({
      "data-part": "task-slot",
      "data-state": current.status,
    })
    .children(
      inline ? null : SlotDetails(h, current, row, context),
      h.div.attr("data-part", "task-slot-actions").children(
        h.button
          .attrs({
            type: "button",
            "data-part": "task-toggle",
            "aria-label": isDone
              ? `Undo ${label}`
              : `Mark ${title} done${memberSuffix}${daySuffix}`,
            "aria-pressed": isDone ? "true" : "false",
          })
          .disabled(isSkipped || isMissed || busy)
          .on("click", TaskBoardMessage.ClickedDoneToggle({ slot, pressed: isDone }))
          .children(
            h.span
              .attrs({ "data-part": "task-check", "aria-hidden": "true" })
              .style({ "--task-check-fill": assigned?.colour }),
          ),
        isMissed
          ? null
          : Menu(h, {
              key: menuId,
              props: {
                open: openMenu === menuId,
                items: menuItems,
                disabled: busy,
              },
              onEmit: {
                RequestedOpen: () => TaskBoardMessage.RequestedOpenTaskMenu({ menuId }),
                RequestedClose: () => TaskBoardMessage.RequestedCloseTaskMenu({ menuId }),
                Picked: ({ value }) =>
                  value === "undo" || value === "skipped"
                    ? TaskBoardMessage.PickedTaskMenuAction({ slot, status: value })
                    : undefined,
                Highlighted: () => undefined,
                RequestedQuery: () => undefined,
                Settled: () => undefined,
              },
              view: (menu) =>
                h.div(
                  menu
                    .trigger({ element: h.button })
                    .attrs({
                      "aria-label": `Actions for ${label}`,
                      "data-part": "task-menu-trigger",
                    })
                    .children("⋯"),
                  menu.positioner(h.div).children(
                    menu
                      .popup(h.div)
                      .attr("data-part", "task-menu")
                      .children(
                        menuItems.map((item) =>
                          menu
                            .item({ element: h.div.key(item.value), value: item.value })
                            .attr("data-part", "task-menu-item")
                            .children(item.label),
                        ),
                      ),
                  ),
                ),
            }),
      ),
    );
};

const TaskRow = (h: BoardHtml, row: BoardRow, context: RowContext, timeZone: string) => {
  const { occurrence, slots, late } = row;
  const { title, icon, due, dueInstant } = occurrence;
  const finished = slots.every(({ status }) => status === "done" || status === "skipped");
  const missed = slots.every(({ status }) => status === "missed");
  const inline = context.layout === "columns" && slots.length === 1;
  const firstSlot = slots[0];

  const time =
    dueInstant !== null && due?._tag !== "Date"
      ? new Intl.DateTimeFormat(undefined, { timeStyle: "short", timeZone }).format(
          new Date(dueInstant),
        )
      : null;

  return h.li
    .key(occurrence.id)
    .attrs({
      "data-part": "task-row",
      "data-state": missed ? "missed" : finished ? "finished" : "open",
      "data-inline-controls": inline ? "" : undefined,
    })
    .children(
      h.div.attr("data-part", "task-description").children(
        icon === undefined
          ? null
          : h.span.attrs({ "data-part": "task-icon", "aria-hidden": "true" }).children(icon),
        h.div(
          h.button
            .attrs({
              "data-part": "task-title",
              "aria-haspopup": "dialog",
              type: "button",
            })
            .on("click", TaskBoardMessage.ClickedTaskTitle({ taskId: occurrence.taskId }))
            .children(title),
          h.div
            .attr("data-part", "task-detail")
            .children(
              context.day === null ? null : h.span(context.day),
              time,
              late ? h.span.attr("data-task-marker", "late").children("Late") : null,
              inline && firstSlot !== undefined ? SlotDetails(h, firstSlot, row, context) : null,
            ),
        ),
      ),
      h.div
        .attr("data-part", "task-slots")
        .children(slots.map((current) => SlotControls(h, current, row, context, inline))),
    );
};

export const TaskBoardNoDeps = Board.make({
  init: ({ props }) => ({
    live: props.live,
    now: props.initialTime ?? null,
    openMenu: null,
    error: props.initialError ?? null,
    pendingWrites: [],
    editor: null,
    viewsMenuOpen: false,
  }),
  update: {
    ClickedAddTask: ($) =>
      $.evolve({
        editor: BoardEditor.NewTask({
          position: nextPosition(getValue($.queries.tasks) ?? []),
        }),
      }),
    ClickedTaskTitle: ($, { taskId }) => {
      const task = getValue($.queries.tasks)?.find(({ id }) => id === taskId);

      return task === undefined
        ? $.model
        : $.evolve({
            editor: BoardEditor.Task({ id: task.id }),
          });
    },
    RequestedOpenViewsMenu: ($) => $.evolve({ viewsMenuOpen: true }),
    RequestedCloseViewsMenu: ($) => $.evolve({ viewsMenuOpen: false }),
    ClickedAddView: ($) =>
      $.evolve({
        viewsMenuOpen: false,
        editor: BoardEditor.NewView({
          position: nextPosition(getValue($.queries.views) ?? []),
        }),
      }),
    ClickedEditView: ($, { viewId }) => {
      const view = getValue($.queries.views)?.find(({ id }) => id === viewId);

      return view === undefined
        ? $.model
        : $.evolve({
            viewsMenuOpen: false,
            editor: BoardEditor.View({ id: view.id }),
          });
    },
    RequestedCloseTaskEditor: ($) => $.evolve({ editor: null }),
    RequestedCloseTaskViewEditor: ($) => $.evolve({ editor: null }),
    CreatedTaskViewEditor: ($, { viewId }) =>
      $.evolve({ editor: null }).emit(TaskBoardEvents.RequestedView({ viewId })),
    FoundMissingView: ($, { viewId }) => {
      const views = getValue($.queries.views);

      if ($.props.viewId !== viewId || views === undefined) return $.model;

      const fallback = selectedView(views, viewId);

      return fallback?.id === viewId
        ? $.model
        : $.emit(TaskBoardEvents.RequestedView({ viewId: fallback?.id }));
    },
    SelectedViewTabs: ($, { viewId }) =>
      $.evolve({ openMenu: null }).emit(TaskBoardEvents.RequestedView({ viewId })),
    RequestedOpenTaskMenu: ($, { menuId }) => $.evolve({ openMenu: menuId }),
    RequestedCloseTaskMenu: ($, { menuId }) =>
      $.model.openMenu === menuId ? $.evolve({ openMenu: null }) : $.model,
    PickedTaskMenuAction: writeSlot,
    ClickedDoneToggle: ($, { slot, pressed }) =>
      writeSlot(
        $,
        TaskBoardMessage.PickedTaskMenuAction({
          slot,
          status: pressed ? "undo" : "done",
        }),
      ),
    SucceededWriteCompletion: ($, { slotId }) =>
      $.evolve({ pendingWrites: $.model.pendingWrites.filter((write) => write.slotId !== slotId) }),
    FailedWriteCompletion: ($, { slotId, reason }) =>
      $.evolve({
        pendingWrites: $.model.pendingWrites.filter((write) => write.slotId !== slotId),
        error: reason,
      }),
    DismissedError: ($) => $.evolve({ error: null }),
    ClickedRetry: ($) => $.run(RefreshBoard.make({ all: true })),
    ReceivedChange: ($) => $.run(RefreshBoard.make({ all: true })),
    ResumedBoard: ($) => $.run(SampleBoardClock.make()),
    ReadBoardClock: ($, { now }) => {
      if ($.model.now === now) return $.model;
      const next = $.evolve({ now });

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

    if (!model.live) return [missingView];

    const wakeAt =
      model.now === null
        ? null
        : nextBoardRefresh(model.now, props.timeZone, getValue(queries.occurrences) ?? []);

    return [
      missingView,
      Subscription.make(
        "changes",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(TaskBoardMessage.ReceivedChange())),
      ),
      Subscription.make("clock", wakeAt, (wakeAt) =>
        Stream.fromEffect(
          Effect.gen(function* () {
            let now = yield* Clock.currentTimeMillis;

            while (wakeAt !== null && now < wakeAt) {
              yield* Effect.sleep(wakeAt - now);
              now = yield* Clock.currentTimeMillis;
            }

            return TaskBoardMessage.ReadBoardClock({ now });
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
    const saved = getValue(views) ?? [];
    const view = selectedView(saved, h.props.viewId);
    const { timeZone, density } = h.props;

    const range =
      model.now !== null && view !== undefined ? boardRange(model.now, timeZone, view.range) : null;

    const dateText = range?.days.map(dayLabel);

    const renderBoard = () => {
      if (
        [members, views, tasks, occurrences].some(
          (result: AsyncResult.AsyncResult<unknown, unknown>) => AsyncResult.isFailure(result),
        )
      ) {
        return h.div
          .attr("role", "status")
          .children(
            h.p("The task board couldn’t load."),
            h.button
              .attr("type", "button")
              .on("click", TaskBoardMessage.ClickedRetry())
              .children("Retry"),
          );
      }

      if (AsyncResult.isSuccess(views) && saved.length === 0) return h.p("No saved task views.");

      if (
        view === undefined ||
        range === null ||
        model.now === null ||
        !AsyncResult.isSuccess(members) ||
        !AsyncResult.isSuccess(tasks) ||
        !AsyncResult.isSuccess(occurrences)
      )
        return h.p.attr("role", "status").children("Loading tasks…");

      if (tasks.value.length === 0) {
        return h.div
          .class("onboarding")
          .children(
            h.h3("Add your first task"),
            h.p("Start with a chore or routine you want the household to see."),
            h.button
              .class("editor-button editor-primary")
              .attr("type", "button")
              .on("click", TaskBoardMessage.ClickedAddTask())
              .children("Add first task"),
          );
      }

      const byId = new Map(members.value.map((member) => [member.id, member]));
      const today = localDay(model.now, timeZone);
      const showRowDay = view.range === "week" && view.groupBy !== "due";

      const busySlots = new Set(model.pendingWrites.map(({ slotId }) => slotId));
      const rows = model.pendingWrites.reduce(patchSlot, occurrences.value);

      const sections = groupBoard(view, rows, members.value, {
        today,
        days: range.days,
        positions: new Map(tasks.value.map(({ id, position }) => [id, position])),
      });

      return h.div.attrs({ "data-part": "task-sections", "data-layout": view.layout }).children(
        sections.length === 0
          ? h.p("No tasks in this view.")
          : sections.map((section) =>
              h.section
                .key(section.id)
                .attr("data-part", "task-section")
                .children(
                  section.title === null
                    ? null
                    : h.h3
                        .attr("data-part", "task-section-title")
                        .children(
                          section.member === undefined ? null : MemberDot(h, section.member),
                          section.title,
                        ),
                  section.rows.length === 0
                    ? h.p.attr("data-part", "task-empty").children("No tasks")
                    : h.ul.attr("data-part", "task-rows").children(
                        section.rows.map((row) =>
                          TaskRow(
                            h,
                            row,
                            {
                              sectionId: section.id,
                              layout: view.layout,
                              byId,
                              openMenu: model.openMenu,
                              busySlots,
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
                ),
            ),
      );
    };

    const memberList = getValue(members) ?? [];
    const { editor } = model;
    const editingTask = Predicate.isTagged("Task")(editor);
    const editingView = Predicate.isTagged("View")(editor);

    const taskEditor =
      (editingTask || Predicate.isTagged("NewTask")(editor)) && model.now !== null
        ? TaskEditorNoDeps(h, {
            key: editingTask ? editor.id : undefined,
            props: {
              task: editingTask ? editorItem(tasks, editor.id) : null,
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
            key: editingView ? editor.id : undefined,
            props: {
              view: editingView ? editorItem(views, editor.id) : null,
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

    if (
      h.props.settingsHref !== undefined &&
      memberList.length === 0 &&
      getValue(tasks)?.length === 0 &&
      AsyncResult.isSuccess(members)
    ) {
      return h.section
        .attrs({ "data-task-board": "", "data-density": density })
        .children(
          h.header.attr("data-part", "task-header").children(h.h1("Tasks")),
          FirstRun(h, { props: { settingsHref: h.props.settingsHref } }),
        );
    }

    const viewActions = [
      { value: "add", label: "Add view" },
      ...(view === undefined ? [] : [{ value: "edit", label: "Edit view" }]),
    ];

    return h.section.attrs({ "data-task-board": "", "data-density": density }).children(
      h.header.attr("data-part", "task-header").children(
        h.h1("Tasks"),
        dateText === undefined
          ? null
          : h.p
              .attr("data-part", "task-date")
              .children(
                dateText.length === 1 ? dateText[0] : `${dateText[0]} – ${dateText.at(-1)}`,
              ),
        h.div.class("task-header-actions").children(
          h.button
            .class("editor-button editor-primary")
            .attrs({ type: "button", "aria-haspopup": "dialog" })
            .disabled(
              model.now === null ||
                !AsyncResult.isSuccess(tasks) ||
                !AsyncResult.isSuccess(members),
            )
            .on("click", TaskBoardMessage.ClickedAddTask())
            .children("Add task"),
          Menu(h, {
            key: "views",
            props: {
              open: model.viewsMenuOpen,
              items: viewActions,
              disabled: !AsyncResult.isSuccess(views) || !AsyncResult.isSuccess(members),
            },
            onEmit: {
              RequestedOpen: () => TaskBoardMessage.RequestedOpenViewsMenu(),
              RequestedClose: () => TaskBoardMessage.RequestedCloseViewsMenu(),
              Picked: ({ value }) => {
                if (value === "add") return TaskBoardMessage.ClickedAddView();

                if (view !== undefined)
                  return TaskBoardMessage.ClickedEditView({ viewId: view.id });
              },
              Highlighted: () => undefined,
              RequestedQuery: () => undefined,
              Settled: () => undefined,
            },
            view: (menu) =>
              h.div(
                menu
                  .trigger({ element: h.button.class("editor-button task-views-trigger") })
                  .children("Views"),
                menu.positioner(h.div).children(
                  menu
                    .popup(h.div)
                    .attrs({ "data-part": "task-menu", "aria-label": "Views" })
                    .children(
                      viewActions.map(({ value, label }) =>
                        menu
                          .item({ element: h.div.key(value), value })
                          .attr("data-part", "task-menu-item")
                          .children(label),
                      ),
                    ),
                ),
              ),
          }),
        ),
      ),
      h.props.settingsHref !== undefined &&
        memberList.length === 0 &&
        AsyncResult.isSuccess(members)
        ? FirstRun(h, { props: { settingsHref: h.props.settingsHref } })
        : null,
      taskEditor,
      viewEditor,
      view === undefined
        ? renderBoard()
        : Tabs(h, {
            props: { value: view.id, tabs: saved.map(({ id }) => ({ value: id })) },
            onEmit: {
              Selected: ({ value }) => TaskBoardMessage.SelectedViewTabs({ viewId: value }),
            },
            view: (tabs) =>
              tabs.root(h.div).children(
                tabs
                  .list(h.div)
                  .attrs({ "data-part": "task-view-tabs", "aria-label": "Task views" })
                  .children(
                    saved.map(({ id, name }) =>
                      tabs
                        .tab({ element: h.button.key(id), value: id })
                        .attr("data-part", "task-view-tab")
                        .children(name),
                    ),
                  ),
                tabs
                  .panel({ element: h.div.key(view.id), value: view.id })
                  ?.children(renderBoard()),
              ),
          }),
      model.error === null
        ? null
        : h.div
            .attr("data-part", "task-toast")
            .children(
              h.p
                .attr("role", "alert")
                .children(
                  model.error === "conflict"
                    ? "Can’t undo this task because a later cycle already has activity."
                    : "Couldn’t save this change. Try again.",
                ),
              h.button
                .attrs({ type: "button", "aria-label": "Dismiss error" })
                .on("click", TaskBoardMessage.DismissedError())
                .children("×"),
            ),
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
      SaveTask.layer,
      DeleteTask.layer,
      SaveView.layer,
      DeleteView.layer,
      RefreshBoard.layer,
      SampleBoardClock.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(Api.layer)),
  ),
);
