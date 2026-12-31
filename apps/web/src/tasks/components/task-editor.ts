import { ListTaskOccurrences } from "../queries/list-task-occurrences.ts";
import { ListTasks } from "../queries/list-tasks.ts";
import { ReadTaskStreaks } from "../queries/read-task-streaks.ts";
import { Command, Component, Mount, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Alert } from "#components/ui/alert";
import { Chips, MultiChips } from "#components/ui/chips";
import { DiscardQuestion } from "#components/discard-question";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import { DateInput, DateDraft, emptyDateDraft, checkDate } from "#components/ui/date-input";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { NumberInput } from "#components/ui/number-input";
import { Select } from "#components/ui/select";
import { Sheet } from "#components/ui/sheet";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { TimeInput } from "#components/ui/time-input";
import { TimeZone, Weekday } from "@fridgedoor/calendar/model";
import { Member } from "@fridgedoor/domain/members";
import { PartOfDay, Task, TaskDetails } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Match, Result, Schema, Stream } from "effect";
import { TasksApi } from "#api/services/api";
import {
  EditorItemStatus,
  EditorNotice,
  EditorWriteError,
  editorError,
  partsOfDay,
  memberOptions,
} from "./editor-controls.ts";
import {
  ScheduleDraft,
  SchedulePreset,
  defaultSchedule,
  readSchedule,
  writeSchedule,
} from "#domain/tasks/task-schedule";

const isItemStatus = Schema.is(EditorItemStatus);

export const TaskEditorMessage = UiSchema.TaggedEnum({
  UpdatedTitle: { value: Schema.String },
  PickedIcon: { icon: Schema.String },
  PickedAssignees: { assignees: Schema.Array(Schema.String) },
  PickedCompletion: { value: TaskDetails.fields.completion },
  PickedPreset: { preset: SchedulePreset },
  ClickedChangeSchedule: {},
  EditedDate: { input: DateDraft },
  UpdatedScheduleField: {
    name: Schema.Literals(["date", "time", "everyDays"]),
    value: Schema.String,
  },
  PickedTiming: { timing: ScheduleDraft.fields.timing },
  PickedWeekdays: { days: Schema.Array(Weekday) },
  PickedPartsOfDay: { parts: Schema.Array(PartOfDay) },
  SubmittedTask: {},
  RequestedOpenDeleteDialog: {},
  RequestedCloseDeleteDialog: {},
  ConfirmedDelete: {},
  RequestedCloseDrawer: {},
  ClickedCancel: {},
  ClickedKeepEditing: {},
  ClickedDiscard: {},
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
  ["", "None"],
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

const titleInput = Html.ref("TaskEditorTitle", "input");

/**
 * Starts the editor in its title box. The sheet first focuses its close button,
 * so this moves focus on once the sheet has taken it.
 */
export const StartInTitle = Mount.makeStream("StartInTitle", {}, (field: HTMLElement) =>
  Stream.callback<never>(() =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const listeners = new AbortController();
        const sheet = field.closest("[role=dialog]");

        const start = () => {
          const input = field.querySelector("input");

          input?.focus();

          if (input !== null) input.scrollLeft = 0;
        };

        if (sheet?.contains(field.ownerDocument.activeElement) === true) start();
        else sheet?.addEventListener("focusin", start, { once: true, signal: listeners.signal });

        return listeners;
      }),
      (listeners) => Effect.sync(() => listeners.abort()),
    ),
  ),
);

function picker<const Value extends string>(
  h: EditorHtml,
  label: string,
  value: NoInfer<Value>,
  choices: ReadonlyArray<readonly [Value, string]>,
  disabled: boolean,
  changed: (value: Value) => typeof TaskEditorMessage.Type,
) {
  return Field(h, {
    key: label,
    label,
    disabled,
    kind: "popup",
    control: (field) =>
      Select(h, {
        field,
        value,
        options: choices.map(([value, label]) => ({ value, label })),
        onSelect: changed,
      }),
  });
}

function scheduleDate(draft: typeof ScheduleDraft.Type, input: typeof DateDraft.Type) {
  return {
    value: draft.date || null,
    draft: input,
    required: draft.preset !== "once" || draft.timing === "time",
  };
}

function ScheduleFields(
  h: EditorHtml,
  draft: typeof ScheduleDraft.Type,
  input: typeof DateDraft.Type,
  schedule: TaskDetails["schedule"] | undefined,
  today: string,
  busy: boolean,
) {
  const { preset, time, timeZone, timing, days, parts, everyDays } = draft;

  if (preset === "custom") {
    const summary =
      schedule &&
      Match.valueTags(schedule, {
        Repeating: ({ rrule, start }) => `${rrule.freq.toLowerCase()} · starts ${start.value}`,
        Once: ({ due }) => due?.value,
        AfterCompletion: ({ start }) => start,
      });

    const replace = Button(h, {
      label: "Replace schedule",
      disabled: busy,
      onPress: TaskEditorMessage.ClickedChangeSchedule(),
    });

    return Stack(h, {
      element: h.fieldset.key("custom-schedule"),
      children: [
        Text(h, { element: h.legend, strong: true, children: ["Schedule"] }),
        Text(h, { children: [`Custom schedule${summary === undefined ? "" : ` · ${summary}`}`] }),
        h.div.children(replace),
      ],
    });
  }

  const afterCompletion = preset === "afterCompletion";
  let dateLabel = "Start date";

  if (preset === "once") dateLabel = "Due date";

  if (preset === "weekly" || preset === "weekdays") dateLabel = "Start on or after";
  const options = scheduleDate(draft, input);

  const repeatField = picker(h, "Repeat", preset, presets, busy, (preset) =>
    TaskEditorMessage.PickedPreset({ preset }),
  );

  const { error } = checkDate(options);

  const dateField = Field(h, {
    key: "date",
    error,
    label: !options.required ? "Due date (optional)" : dateLabel,
    disabled: busy,
    kind: "popup",
    control: (field) =>
      DateInput(h, {
        field,
        ...options,
        onDraft: (input) => TaskEditorMessage.EditedDate({ input }),
        today,
        onChange: (value) =>
          TaskEditorMessage.UpdatedScheduleField({ name: "date", value: value ?? "" }),
      }),
  });

  const weekdaysField =
    preset === "weekly" &&
    Field(h, {
      key: "weekdays",
      label: "Repeat on",
      disabled: busy,
      kind: "group",
      control: (field) =>
        MultiChips(h, {
          field,
          values: days,
          options: weekdays.map(([value, label]) => ({ value, label })),
          onChange: (days) => TaskEditorMessage.PickedWeekdays({ days }),
        }),
    });

  const everyDaysField =
    afterCompletion &&
    Field(h, {
      key: "every-days",
      label: "Days after completion",
      disabled: busy,
      control: (field) =>
        NumberInput(h, {
          field,
          value: everyDays === "" ? null : Number(everyDays),
          min: 1,
          max: 365,
          onChange: (value) =>
            TaskEditorMessage.UpdatedScheduleField({
              name: "everyDays",
              value: value === null ? "" : String(value),
            }),
        }),
    });

  const timingField = picker(
    h,
    "Time of day",
    timing,
    afterCompletion ? timings.slice(0, 2) : timings,
    busy,
    (timing) => TaskEditorMessage.PickedTiming({ timing }),
  );

  const timeField =
    timing === "time" &&
    Field(h, {
      key: "time",
      label: `Due time (${timeZone})`,
      disabled: busy,
      kind: "popup",
      control: (field) =>
        TimeInput(h, {
          field,
          value: time === "" ? null : time,
          onChange: (value) =>
            TaskEditorMessage.UpdatedScheduleField({ name: "time", value: value ?? "" }),
        }),
    });

  const partChips =
    timing === "parts" &&
    MultiChips(h, {
      key: "parts",
      label: "Parts of day",
      values: parts,
      options: partsOfDay.map(([value, label]) => ({ value, label, disabled: busy })),
      onChange: (parts) => TaskEditorMessage.PickedPartsOfDay({ parts }),
    });

  return Stack(h, {
    element: h.fieldset.key("schedule"),
    children: [
      Text(h, { element: h.legend, strong: true, children: ["Schedule"] }),
      repeatField,
      dateField,
      weekdaysField,
      everyDaysField,
      timingField,
      timeField,
      partChips,
    ],
  });
}

const TaskEditorProps = Schema.Struct({
  open: Schema.optionalKey(Schema.Boolean),
  triggerId: Schema.optional(Schema.String),
  readOnly: Schema.optionalKey(Schema.Boolean),
  task: Schema.Union([Task, Schema.Null, EditorItemStatus]),
  members: Schema.Array(Member),
  today: Schema.String,
  timeZone: TimeZone,
  position: Schema.Int,
});

const TaskEditorModel = Schema.Struct({
  title: Schema.String,
  missingTitle: Schema.Boolean,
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
  removing: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  opened: Schema.String,
  dateDraft: DateDraft,
  asking: Schema.Boolean,
});

function draftText({
  title,
  icon,
  assignees,
  completion,
  draft,
  customSchedule,
}: Pick<
  typeof TaskEditorModel.Type,
  "title" | "icon" | "assignees" | "completion" | "draft" | "customSchedule"
>) {
  return JSON.stringify([
    title,
    icon,
    assignees.toSorted(),
    completion,
    { ...draft, days: draft.days.toSorted(), parts: draft.parts.toSorted() },
    customSchedule,
  ]);
}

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

    const fields = {
      title: task?.title ?? "",
      icon: task?.icon ?? "",
      assignees: task?.assignees ?? [],
      completion: task?.completion ?? "any",
      draft,
      customSchedule:
        draft.preset === "custom" && task !== null
          ? { schedule: task.schedule, partsOfDay: task.partsOfDay }
          : null,
    };

    return {
      ...fields,
      opened: draftText(fields),
      missingTitle: false,
      dateDraft: emptyDateDraft,
      asking: false,
      initialVersion: task?.version ?? null,
      conflictVersion: null,
      deleted: false,
      busy: false,
      confirming: false,
      removing: null,
      error: null,
    };
  },
  update: {
    UpdatedTitle: ($, { value }) =>
      $.evolve({ title: value, missingTitle: $.model.missingTitle && value.trim() === "" }),
    PickedIcon: ($, { icon }) => $.evolve({ icon }),
    PickedAssignees: ($, { assignees }) => $.evolve({ assignees }),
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
      $.evolve({
        dateDraft: emptyDateDraft,
        draft: defaultSchedule($.props.today, $.props.timeZone),
        customSchedule: null,
      }),
    EditedDate: ($, { input }) => ($.model.busy ? $.model : $.evolve({ dateDraft: input })),
    UpdatedScheduleField: ($, { name, value }) =>
      $.evolve({
        dateDraft: name === "date" ? emptyDateDraft : $.model.dateDraft,
        draft: { ...$.model.draft, [name]: value },
      }),
    PickedTiming: ($, { timing }) => $.evolve({ draft: { ...$.model.draft, timing } }),
    PickedWeekdays: ($, { days }) => $.evolve({ draft: { ...$.model.draft, days } }),
    PickedPartsOfDay: ($, { parts }) => $.evolve({ draft: { ...$.model.draft, parts } }),
    RequestedCloseDrawer: ($) => {
      const { busy, deleted, removing } = $.model;

      if (busy) return $.model;
      const gone = deleted || ($.props.task === "deleted" && removing === null);

      const { draft, dateDraft } = $.model;
      const pending = checkDate(scheduleDate(draft, dateDraft));

      const fields =
        dateDraft.text === null
          ? $.model
          : { ...$.model, draft: { ...draft, date: pending.value ?? dateDraft.text } };

      return !gone && draftText(fields) !== $.model.opened
        ? $.evolve({ asking: true })
        : $.emit(TaskEditorEvents.RequestedClose());
    },
    ClickedCancel: ($) => ($.model.busy ? $.model : $.emit(TaskEditorEvents.RequestedClose())),
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    ClickedDiscard: ($) => $.evolve({ asking: false }).emit(TaskEditorEvents.RequestedClose()),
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

      if (title.trim() === "")
        return $.evolve({ missingTitle: true, error: null }).run(
          HtmlCommand.focus(titleInput, () => Component.noop),
        );

      const date = checkDate(scheduleDate(draft, $.model.dateDraft));

      if (draft.preset !== "custom" && date.value === undefined)
        return $.evolve({ dateDraft: { ...$.model.dateDraft, attempted: true }, error: null });
      const resolved = draft.preset === "custom" ? draft : { ...draft, date: date.value ?? "" };
      const scheduled = writeSchedule(resolved, customSchedule);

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

      return $.evolve({ draft: resolved, dateDraft: emptyDateDraft, busy: true, error: null }).run(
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

      return $.evolve({ busy: true, confirming: false, removing: task.title, error: null }).run(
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
        Conflict: () => $.evolve({ busy: false, removing: null, conflictVersion: version }),
        Deleted: () => $.evolve({ busy: false, removing: null, deleted: true }),
        Rejected: ({ reason, allowanceMemberId }) => {
          const name =
            $.props.members.find(({ id }) => id === allowanceMemberId)?.name ?? allowanceMemberId;

          return $.evolve({
            busy: false,
            removing: null,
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
    const { removing } = model;
    const deleted = model.deleted || (current === "deleted" && removing === null);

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

    const titleField = Field(h, {
      key: "title",
      label: "Title",
      error: model.missingTitle ? "Enter a title." : undefined,
      control: (field) =>
        Input(h, {
          field,
          ref: titleInput,
          value: title,
          required: true,
          readOnly: busy,
          onInput: (value) => TaskEditorMessage.UpdatedTitle({ value }),
        }),
    });

    const custom = icon !== "" && !icons.some(([emoji]) => emoji === icon);

    const iconField = Field(h, {
      key: "icon",
      label: "Icon",
      disabled: busy,
      kind: "group",
      control: (field) =>
        Chips(h, {
          field,
          value: icon,
          options: [
            ...icons.map(([value, name]) =>
              value === ""
                ? { value, label: name }
                : { value, label: value, accessibleLabel: name },
            ),
            ...(custom ? [{ value: icon, label: icon }] : []),
          ],
          onSelect: (icon) => TaskEditorMessage.PickedIcon({ icon }),
        }),
    });

    const completionField =
      assignees.length > 1 &&
      picker(
        h,
        "Who completes it",
        completion,
        [
          ["each", "Everyone does it"],
          ["any", "Anyone can do it"],
        ],
        busy,
        (value) => TaskEditorMessage.PickedCompletion({ value }),
      );

    const assigneeFields = Field(h, {
      key: "assignees",
      label: "Assignees",
      disabled: busy,
      kind: "group",
      hint: "With no assignees, the task is up for grabs.",
      control: (field) =>
        MultiChips(h, {
          field,
          values: assignees,
          options: memberOptions(members, busy),
          onChange: (assignees) => TaskEditorMessage.PickedAssignees({ assignees }),
        }),
    });

    const scheduleFields = ScheduleFields(
      h,
      draft,
      model.dateDraft,
      customSchedule?.schedule,
      h.props.today,
      busy,
    );

    const removedName = task?.title ?? removing;

    const deleteDialog =
      !deleted &&
      removedName !== null &&
      ConfirmDialog(h, {
        open: confirming && h.props.open !== false,
        title: "Delete task?",
        message: `“${removedName}” will be removed from the household board.`,
        confirm: { label: "Confirm delete", onPress: TaskEditorMessage.ConfirmedDelete() },
        onCancel: TaskEditorMessage.RequestedCloseDeleteDialog(),
        onOpen: TaskEditorMessage.RequestedOpenDeleteDialog(),
        trigger: (part) =>
          Button(h, { label: "Delete task", variant: "danger", disabled: writeDisabled, part }),
      });

    const deletedAlert =
      deleted &&
      Alert(h, { tone: "danger", live: true, message: "This task was deleted on another device." });

    const discardQuestion = DiscardQuestion(h, {
      open: model.asking && h.props.open !== false,
      onKeep: TaskEditorMessage.ClickedKeepEditing(),
      onDiscard: TaskEditorMessage.ClickedDiscard(),
    });

    return Sheet(h, {
      open: h.props.open !== false,
      triggerId: h.props.triggerId,
      title: current === null ? "Add task" : "Edit task",
      focusTitle: false,
      saving: busy,
      onClose: TaskEditorMessage.RequestedCloseDrawer(),
      onSubmit: TaskEditorMessage.SubmittedTask(),
      children: deleted
        ? [deletedAlert, discardQuestion]
        : [
            h.div.key("title").onMount(StartInTitle()).children(titleField),
            iconField,
            assigneeFields,
            completionField,
            scheduleFields,
            EditorNotice(h, notice, busy),
            ...(deleteDialog === false ? [] : [h.div.key("delete").children(deleteDialog)]),
            discardQuestion,
          ],
      actions: (close) =>
        deleted
          ? [Button(h, { key: "close", label: "Close", part: close })]
          : [
              Button(h, {
                key: "cancel",
                label: "Cancel",
                disabled: busy,
                onPress: TaskEditorMessage.ClickedCancel(),
              }),
              Button(h, {
                key: "save",
                label: "Save task",
                variant: "primary",
                type: "submit",
                pending: busy,
                disabled: writeDisabled,
              }),
            ],
    });
  },
});

export const TaskEditor = TaskEditorNoDeps.pipe(
  Component.provide(
    Layer.merge(SaveTask.layer, DeleteTask.layer).pipe(Layer.provide(TasksApi.layer)),
  ),
);
