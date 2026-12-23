import { ListTaskOccurrences, ListTasks, ReadTaskStreaks } from "#queries/task-board";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Drawer } from "effect/ui/kit";
import { TimeZone, Weekday } from "@fridgedoor/calendar/model";
import { Member } from "@fridgedoor/domain/members";
import { PartOfDay, Task, TaskDetails } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Match, Result, Schema } from "effect";
import { TasksApi } from "../services/api.ts";
import {
  ConfirmDelete,
  EditorItemStatus,
  EditorWriteError,
  EditorChip,
  EditorSelect,
  MemberChoices,
  editorError,
  partsOfDay,
  toggleChoice,
} from "./editor-controls.ts";
import {
  ScheduleDraft,
  SchedulePreset,
  defaultSchedule,
  readSchedule,
  writeSchedule,
} from "./task-schedule.ts";

const isItemStatus = Schema.is(EditorItemStatus);

export const TaskEditorMessage = UiSchema.TaggedEnum({
  UpdatedTitle: { value: Schema.String },
  PickedIcon: { icon: Schema.String },
  ToggledAssignee: { id: Schema.String },
  PickedCompletion: { value: TaskDetails.fields.completion },
  PickedPreset: { preset: SchedulePreset },
  ClickedChangeSchedule: {},
  UpdatedScheduleField: {
    name: Schema.Literals(["date", "time", "everyDays"]),
    value: Schema.String,
  },
  PickedTiming: { timing: ScheduleDraft.fields.timing },
  ToggledWeekday: { day: Weekday },
  ToggledPartOfDay: { part: PartOfDay },
  SubmittedTask: {},
  RequestedOpenDeleteDialog: {},
  RequestedCloseDeleteDialog: {},
  ConfirmedDelete: {},
  RequestedCloseDrawer: {},
  SucceededSaveTask: {},
  SucceededDeleteTask: {},
  FailedTaskWrite: {
    error: EditorWriteError,
    version: Schema.NullOr(Task.fields.version),
  },
});

export const TaskEditorEvents = UiSchema.TaggedEnum({ RequestedClose: {} });

export class SaveTask extends Command.Service<SaveTask>()("tasks/SaveTask", {
  args: {
    original: Schema.NullOr(Schema.Struct({ id: Task.fields.id, version: Task.fields.version })),
    details: TaskDetails,
  },
  success: Schema.Void,
  error: EditorWriteError,
  invalidates: () => [ListTasks, ListTaskOccurrences],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ original, details }) =>
          (original === null
            ? api.tasks.create({ payload: { ...details, id: crypto.randomUUID() } })
            : api.tasks.update({
                params: { taskId: original.id },
                payload: { ...details, version: original.version },
              })
          ).pipe(Effect.asVoid, Effect.mapError(editorError)),
    ),
  );
}

export class DeleteTask extends Command.Service<DeleteTask>()("tasks/DeleteTask", {
  args: { id: Task.fields.id, version: Task.fields.version },
  success: Schema.Void,
  error: EditorWriteError,
  invalidates: () => [ListTasks, ListTaskOccurrences, ReadTaskStreaks],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ id, version }) =>
          api.tasks
            .remove({ params: { taskId: id }, query: { version } })
            .pipe(Effect.mapError(editorError)),
    ),
  );
}

const presets = [
  ["once", "Once"],
  ["daily", "Daily"],
  ["weekdays", "Weekdays"],
  ["weekly", "Weekly"],
  ["afterCompletion", "Every N days after it’s done"],
] as const;

const timings = [
  ["anytime", "Anytime"],
  ["parts", "Parts of day"],
  ["time", "Specific time"],
] as const;

const weekdays = [
  ["MO", "Monday"],
  ["TU", "Tuesday"],
  ["WE", "Wednesday"],
  ["TH", "Thursday"],
  ["FR", "Friday"],
  ["SA", "Saturday"],
  ["SU", "Sunday"],
] as const;

const icons = [
  ["", "No icon"],
  ["🪥", "Brush teeth"],
  ["🎒", "School bag"],
  ["🧸", "Toys"],
  ["🧺", "Laundry"],
  ["🧹", "Sweep"],
  ["🍽️", "Dishes"],
  ["🗑️", "Trash"],
  ["🌱", "Plants"],
  ["🐾", "Pets"],
  ["📚", "Reading"],
] as const;

type EditorHtml = Html.H<typeof TaskEditorMessage.Type>;

function ScheduleFields(
  h: EditorHtml,
  draft: typeof ScheduleDraft.Type,
  schedule: TaskDetails["schedule"] | undefined,
) {
  const { preset, date, time, timeZone, timing, days, parts, everyDays } = draft;

  if (preset === "custom") {
    const summary =
      schedule &&
      Match.valueTags(schedule, {
        Repeating: ({ rrule, start }) => `${rrule.freq.toLowerCase()} · starts ${start.value}`,
        Once: ({ due }) => due?.value,
        AfterCompletion: ({ start }) => start,
      });

    return h.fieldset.children(
      h.legend("Schedule"),
      h.p(`Custom schedule${summary === undefined ? "" : ` · ${summary}`}`),
      h.button
        .class("editor-button")
        .attr("type", "button")
        .on("click", TaskEditorMessage.ClickedChangeSchedule())
        .children("Replace schedule"),
    );
  }

  const afterCompletion = preset === "afterCompletion";
  let dateLabel = "Start date";

  if (preset === "once") dateLabel = "Due date";

  if (preset === "weekly" || preset === "weekdays") dateLabel = "Start on or after";
  const optionalDate = preset === "once" && timing !== "time";

  return h.fieldset.children(
    h.legend("Schedule"),
    EditorSelect(h, "Repeat", preset, presets, (preset) =>
      TaskEditorMessage.PickedPreset({ preset }),
    ),
    h.label.class("editor-field").children(
      optionalDate ? "Due date (optional)" : dateLabel,
      h.input
        .attr("type", "date")
        .value(date)
        .on("input", ({ value }) =>
          TaskEditorMessage.UpdatedScheduleField({ name: "date", value }),
        ),
    ),
    preset === "weekly"
      ? h.fieldset.children(
          h.legend("Repeat on"),
          h.div
            .class("editor-choices")
            .children(
              weekdays.map(([day, name]) =>
                EditorChip(
                  h,
                  day,
                  name,
                  days.includes(day),
                  TaskEditorMessage.ToggledWeekday({ day }),
                ),
              ),
            ),
        )
      : null,
    afterCompletion
      ? h.label.class("editor-field").children(
          "Days after completion",
          h.input
            .attrs({ type: "number", min: "1", max: "365", step: "1" })
            .value(everyDays)
            .on("input", ({ value }) =>
              TaskEditorMessage.UpdatedScheduleField({ name: "everyDays", value }),
            ),
        )
      : null,
    EditorSelect(
      h,
      "Time of day",
      timing,
      afterCompletion ? timings.slice(0, 2) : timings,
      (timing) => TaskEditorMessage.PickedTiming({ timing }),
    ),
    timing === "time"
      ? h.label.class("editor-field").children(
          `Due time (${timeZone})`,
          h.input
            .attrs({ type: "time", step: time.endsWith(":00") || time.length < 8 ? "60" : "1" })
            .value(time)
            .on("input", ({ value }) =>
              TaskEditorMessage.UpdatedScheduleField({ name: "time", value }),
            ),
        )
      : null,
    timing === "parts"
      ? h.div
          .class("editor-choices")
          .children(
            partsOfDay.map(([part, label]) =>
              EditorChip(
                h,
                part,
                label,
                parts.includes(part),
                TaskEditorMessage.ToggledPartOfDay({ part }),
              ),
            ),
          )
      : null,
  );
}

const TaskEditorProps = Schema.Struct({
  readOnly: Schema.optionalKey(Schema.Boolean),
  task: Schema.Union([Task, Schema.Null, EditorItemStatus]),
  members: Schema.Array(Member),
  today: Schema.String,
  timeZone: TimeZone,
  position: Schema.Int,
});

const TaskEditorModel = Schema.Struct({
  title: Schema.String,
  icon: Schema.String,
  assignees: TaskDetails.fields.assignees,
  completion: TaskDetails.fields.completion,
  draft: ScheduleDraft,
  customSchedule: Schema.NullOr(
    Schema.Struct({
      schedule: TaskDetails.fields.schedule,
      partsOfDay: TaskDetails.fields.partsOfDay,
    }),
  ),
  initialVersion: Schema.NullOr(Task.fields.version),
  conflictVersion: Schema.NullOr(Task.fields.version),
  deleted: Schema.Boolean,
  busy: Schema.Boolean,
  confirming: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
});

export const TaskEditorNoDeps = Html.component({
  name: "TaskEditor",
  props: TaskEditorProps,
  model: TaskEditorModel,
  message: TaskEditorMessage,
  events: TaskEditorEvents,
  restore: false,
}).make({
  init: ({ props: { task: current, today, timeZone } }) => {
    const task = isItemStatus(current) ? null : current;
    const draft = readSchedule(task, today, timeZone);

    return {
      title: task?.title ?? "",
      icon: task?.icon ?? "",
      assignees: task?.assignees ?? [],
      completion: task?.completion ?? "any",
      draft,
      customSchedule:
        draft.preset === "custom" && task !== null
          ? { schedule: task.schedule, partsOfDay: task.partsOfDay }
          : null,
      initialVersion: task?.version ?? null,
      conflictVersion: null,
      deleted: false,
      busy: false,
      confirming: false,
      error: null,
    };
  },
  update: {
    UpdatedTitle: ($, { value }) => $.evolve({ title: value }),
    PickedIcon: ($, { icon }) => $.evolve({ icon: $.model.icon === icon ? "" : icon }),
    ToggledAssignee: ($, { id }) => $.evolve({ assignees: toggleChoice($.model.assignees, id) }),
    PickedCompletion: ($, { value }) => $.evolve({ completion: value }),
    PickedPreset: ($, { preset }) => {
      const { draft } = $.model;

      return $.evolve({
        draft: {
          ...draft,
          preset,
          date: preset !== "once" && draft.date === "" ? $.props.today : draft.date,
          timing:
            preset === "afterCompletion" && draft.timing === "time" ? "anytime" : draft.timing,
        },
      });
    },
    ClickedChangeSchedule: ($) =>
      $.evolve({ draft: defaultSchedule($.props.today, $.props.timeZone), customSchedule: null }),
    UpdatedScheduleField: ($, { name, value }) =>
      $.evolve({ draft: { ...$.model.draft, [name]: value } }),
    PickedTiming: ($, { timing }) => $.evolve({ draft: { ...$.model.draft, timing } }),
    ToggledWeekday: ($, { day }) =>
      $.evolve({ draft: { ...$.model.draft, days: toggleChoice($.model.draft.days, day) } }),
    ToggledPartOfDay: ($, { part }) =>
      $.evolve({ draft: { ...$.model.draft, parts: toggleChoice($.model.draft.parts, part) } }),
    RequestedCloseDrawer: ($) =>
      $.model.busy ? $.model : $.emit(TaskEditorEvents.RequestedClose()),
    RequestedOpenDeleteDialog: ($) => $.evolve({ confirming: true }),
    RequestedCloseDeleteDialog: ($) => $.evolve({ confirming: false }),
    SubmittedTask: ($) => {
      const {
        busy,
        deleted,
        initialVersion,
        conflictVersion,
        title,
        draft,
        customSchedule,
        assignees,
        completion,
        icon,
      } = $.model;

      const { task, position, readOnly } = $.props;

      if (busy || deleted || readOnly || isItemStatus(task)) return $.model;

      if (conflictVersion !== null && task?.version === conflictVersion) return $.model;

      if (title.trim() === "") return $.evolve({ error: "Enter a title." });
      const scheduled = writeSchedule(draft, customSchedule);

      if (Result.isFailure(scheduled)) return $.evolve({ error: scheduled.failure });

      const details = Object.assign(
        {
          ...scheduled.success,
          title: title.trim(),
          assignees,
          completion,
          position: task?.position ?? position,
        },
        icon === "" ? undefined : { icon },
        task?.notes === undefined ? undefined : { notes: task.notes },
      );

      const original =
        task === null
          ? null
          : {
              id: task.id,
              version: conflictVersion === null ? (initialVersion ?? task.version) : task.version,
            };

      return $.evolve({ busy: true, error: null }).run(
        SaveTask.make({ original, details }).pipe(
          Command.match({
            onSuccess: () => TaskEditorMessage.SucceededSaveTask(),
            onFailure: (error) =>
              TaskEditorMessage.FailedTaskWrite({ error, version: original?.version ?? null }),
          }),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    ConfirmedDelete: ($) => {
      const { task, readOnly } = $.props;

      const { busy, confirming, deleted, initialVersion, conflictVersion } = $.model;

      if (task === null || isItemStatus(task) || busy || deleted || readOnly || !confirming)
        return $.model;

      if (task.version === conflictVersion) return $.model;

      const version = conflictVersion === null ? (initialVersion ?? task.version) : task.version;

      return $.evolve({ busy: true, confirming: false, error: null }).run(
        DeleteTask.make({ id: task.id, version }).pipe(
          Command.match({
            onSuccess: () => TaskEditorMessage.SucceededDeleteTask(),
            onFailure: (error) => TaskEditorMessage.FailedTaskWrite({ error, version }),
          }),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    SucceededSaveTask: ($) => $.emit(TaskEditorEvents.RequestedClose()),
    SucceededDeleteTask: ($) => $.emit(TaskEditorEvents.RequestedClose()),
    FailedTaskWrite: ($, { error, version }) =>
      Match.valueTags(error, {
        Conflict: () => $.evolve({ busy: false, conflictVersion: version }),
        Deleted: () => $.evolve({ busy: false, deleted: true }),
        Rejected: ({ reason, allowanceMemberId }) => {
          const name =
            $.props.members.find(({ id }) => id === allowanceMemberId)?.name ?? allowanceMemberId;

          return $.evolve({
            busy: false,
            error:
              name === undefined ? reason : `Review ${name} in Settings → Allowances. ${reason}`,
          });
        },
      }),
  },
  view: (h, model) => {
    const { task: current, members, readOnly } = h.props;

    const {
      busy,
      confirming,
      conflictVersion,
      error,
      title,
      assignees,
      completion,
      icon,
      draft,
      customSchedule,
    } = model;

    const task = isItemStatus(current) ? null : current;
    const deleted = model.deleted || current === "deleted";

    const writeDisabled =
      busy ||
      readOnly ||
      current === "unavailable" ||
      (conflictVersion !== null && task?.version === conflictVersion);

    const conflictNotice =
      conflictVersion === null
        ? null
        : "This task changed on another device. Save again to replace it with your changes, or Cancel to keep theirs.";

    const notice =
      current === "unavailable"
        ? "Couldn’t load this task."
        : readOnly
          ? "Editing needs a fresh update."
          : (error ?? conflictNotice);

    return Drawer(h, {
      props: { open: true, virtualKeyboard: true },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => TaskEditorMessage.RequestedCloseDrawer(),
        Snapped: () => undefined,
        Settled: () => undefined,
      },
      view: (drawer) =>
        h.div(
          drawer.portal(h.div)?.children(
            drawer.backdrop(h.div.class("editor-backdrop")),
            drawer.viewport(h.div.class("editor-viewport editor-drawer-viewport")).children(
              drawer.popup(h.div.class("editor-panel editor-drawer")).children(
                drawer.title(h.h2).children(current === null ? "Add task" : "Edit task"),
                drawer.content(h.div).children(
                  deleted
                    ? h.div(
                        h.p
                          .attr("role", "alert")
                          .children("This task was deleted on another device."),
                        drawer.close(h.button.class("editor-button")).children("Close"),
                      )
                    : h.form
                        .attr("novalidate", "")
                        .on("submit", TaskEditorMessage.SubmittedTask())
                        .children(
                          h.fieldset.disabled(busy).children(
                            h.label.class("editor-field").children(
                              "Title",
                              h.input
                                .attrs({ type: "text", "aria-required": "true" })
                                .value(title)
                                .on("input", ({ value }) =>
                                  TaskEditorMessage.UpdatedTitle({ value }),
                                ),
                            ),
                            h.fieldset.children(
                              h.legend("Icon"),
                              h.div.class("editor-choices").children(
                                icons.map(([emoji, label]) =>
                                  h.button
                                    .key(emoji || "none")
                                    .class("editor-chip")
                                    .attrs({
                                      type: "button",
                                      "aria-label": label,
                                      "aria-pressed": icon === emoji ? "true" : "false",
                                    })
                                    .on("click", TaskEditorMessage.PickedIcon({ icon: emoji }))
                                    .children(emoji || "None"),
                                ),
                                icon !== "" && !icons.some(([emoji]) => emoji === icon)
                                  ? EditorChip(
                                      h,
                                      "current",
                                      icon,
                                      true,
                                      TaskEditorMessage.PickedIcon({ icon }),
                                    )
                                  : null,
                              ),
                            ),
                            h.fieldset.children(
                              h.legend("Assignees"),
                              MemberChoices(h, members, assignees, (id) =>
                                TaskEditorMessage.ToggledAssignee({ id }),
                              ),
                              assignees.length === 0 ? h.p("Up for grabs") : null,
                              assignees.length > 1
                                ? EditorSelect(
                                    h,
                                    "Who completes it",
                                    completion,
                                    [
                                      ["each", "Everyone does it"],
                                      ["any", "Anyone can do it"],
                                    ],
                                    (value) => TaskEditorMessage.PickedCompletion({ value }),
                                  )
                                : null,
                            ),
                            ScheduleFields(h, draft, customSchedule?.schedule),
                          ),
                          notice === null
                            ? null
                            : h.p.class("editor-error").attr("role", "alert").children(notice),
                          h.div.class("editor-actions editor-action-groups").children(
                            task === null
                              ? null
                              : h.div.class("editor-destructive-actions").children(
                                  ConfirmDelete(h, {
                                    kind: "task",
                                    name: task.title,
                                    open: confirming,
                                    busy: writeDisabled,
                                    requested: TaskEditorMessage.RequestedOpenDeleteDialog(),
                                    dismissed: TaskEditorMessage.RequestedCloseDeleteDialog(),
                                    confirmed: TaskEditorMessage.ConfirmedDelete(),
                                  }),
                                ),
                            h.div.class("editor-action-pair").children(
                              drawer
                                .close(h.button.class("editor-button"))
                                .disabled(busy)
                                .children("Cancel"),
                              h.button
                                .class("editor-button editor-primary")
                                .attr("type", "submit")
                                .disabled(writeDisabled)
                                .children(busy ? "Saving…" : "Save task"),
                            ),
                          ),
                        ),
                ),
              ),
            ),
          ),
        ),
    });
  },
});

export const TaskEditor = TaskEditorNoDeps.pipe(
  Component.provide(
    Layer.merge(SaveTask.layer, DeleteTask.layer).pipe(Layer.provide(TasksApi.layer)),
  ),
);
