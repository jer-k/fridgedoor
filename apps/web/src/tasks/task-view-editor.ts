import { ListTaskViews } from "#queries/task-board";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { MultiChips } from "#components/ui/chips";
import { ConfirmDialog } from "#components/ui/confirm-dialog";
import { DiscardQuestion } from "#components/discard-question";
import { Dialog } from "#components/ui/dialog";
import { Grid } from "#components/ui/grid";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Select } from "#components/ui/select";
import { Member } from "@fridgedoor/domain/members";
import { PartOfDay, TaskView, TaskViewDetails } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Match, Schema } from "effect";
import { TasksApi } from "../services/api.ts";
import {
  EditorItemStatus,
  EditorNotice,
  EditorWriteError,
  editorError,
  partsOfDay,
  memberOptions,
} from "./editor-controls.ts";

const options = TaskViewDetails.fields;

const isItemStatus = Schema.is(EditorItemStatus);

export const TaskViewEditorMessage = UiSchema.TaggedEnum({
  UpdatedName: { name: Schema.String },
  PickedGrouping: { groupBy: options.groupBy },
  PickedLayout: { layout: options.layout },
  PickedSort: { sort: options.sort },
  ToggledSettled: {},
  PickedRange: { range: options.range },
  ToggledMemberFilter: {},
  ToggledPartFilter: {},
  PickedMembers: { members: Schema.Array(Schema.String) },
  PickedParts: { parts: Schema.Array(PartOfDay) },
  ToggledVisibility: {
    name: Schema.Literals(["includeUnassigned", "showCompleted", "showSkipped"]),
  },
  RequestedCloseDialog: {},
  ClickedCancel: {},
  ClickedKeepEditing: {},
  ClickedDiscard: {},
  RequestedOpenDeleteDialog: {},
  RequestedCloseDeleteDialog: {},
  ConfirmedDelete: {},
  SubmittedView: {},
  SucceededSaveView: { view: TaskView },
  SucceededDeleteView: { viewId: Schema.String },
  FailedViewWrite: {
    error: EditorWriteError,
    version: Schema.NullOr(TaskView.fields.version),
  },
});

export const TaskViewEditorEvents = UiSchema.TaggedEnum({
  RequestedClose: {},
  Created: { viewId: Schema.String },
  Deleted: { viewId: Schema.String },
});

export class SaveView extends Command.Service<SaveView>()("tasks/SaveView", {
  args: {
    original: Schema.NullOr(
      Schema.Struct({ id: TaskView.fields.id, version: TaskView.fields.version }),
    ),
    details: TaskViewDetails,
  },
  success: TaskView,
  error: EditorWriteError,
  invalidates: () => [ListTaskViews],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ original, details }) =>
          (original === null
            ? api.taskViews.create({ payload: { ...details, id: crypto.randomUUID() } })
            : api.taskViews.update({
                params: { viewId: original.id },
                payload: { ...details, version: original.version },
              })
          ).pipe(Effect.mapError(editorError)),
    ),
  );
}

export class DeleteView extends Command.Service<DeleteView>()("tasks/DeleteView", {
  args: { id: TaskView.fields.id, version: TaskView.fields.version },
  success: Schema.Void,
  error: EditorWriteError,
  invalidates: () => [ListTaskViews],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      TasksApi,
      (api) =>
        ({ id, version }) =>
          api.taskViews
            .remove({ params: { viewId: id }, query: { version } })
            .pipe(Effect.mapError(editorError)),
    ),
  );
}

const defaultFilter = {
  members: null,
  partsOfDay: null,
  includeUnassigned: true,
  showCompleted: true,
  showSkipped: true,
};

const visibility = [
  ["includeUnassigned", "Include unassigned tasks"],
  ["showCompleted", "Show completed tasks"],
  ["showSkipped", "Show skipped tasks"],
] as const;

const TaskViewEditorProps = Schema.Struct({
  /** Set to false to close the editor. Keep it mounted, so it closes with its content. */
  open: Schema.optionalKey(Schema.Boolean),
  /** The control to focus after closing. */
  triggerId: Schema.optional(Schema.String),
  view: Schema.Union([TaskView, Schema.Null, EditorItemStatus]),
  members: Schema.Array(Member),
  position: Schema.Int,
});

const TaskViewEditorModel = Schema.Struct({
  ...options,
  name: Schema.String,
  initialVersion: Schema.NullOr(TaskView.fields.version),
  conflictVersion: Schema.NullOr(TaskView.fields.version),
  deleted: Schema.Boolean,
  busy: Schema.Boolean,
  confirming: Schema.Boolean,
  /** The name of the view this editor is deleting, so it stays shown while closing. */
  removing: Schema.NullOr(Schema.String),
  error: Schema.NullOr(Schema.String),
  /** The draft as the editor opened, to tell whether anything changed. */
  opened: Schema.String,
  /** Whether the editor is asking about the changes before it closes. */
  asking: Schema.Boolean,
});

/** What a person can change here. The order of choices makes no difference. */
function draftText({
  name,
  groupBy,
  layout,
  sort,
  range,
  settled,
  filter,
}: Pick<
  typeof TaskViewEditorModel.Type,
  "name" | "groupBy" | "layout" | "sort" | "range" | "settled" | "filter"
>) {
  return JSON.stringify([
    name,
    groupBy,
    layout,
    sort,
    range,
    settled,
    filter.members?.toSorted() ?? null,
    filter.partsOfDay?.toSorted() ?? null,
    filter.includeUnassigned,
    filter.showCompleted,
    filter.showSkipped,
  ]);
}

type ViewEditorHtml = Html.H<typeof TaskViewEditorMessage.Type>;

function picker<const Value extends string>(
  h: ViewEditorHtml,
  label: string,
  value: NoInfer<Value>,
  choices: ReadonlyArray<readonly [Value, string]>,
  disabled: boolean,
  changed: (value: Value) => typeof TaskViewEditorMessage.Type,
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

function tick(
  h: ViewEditorHtml,
  label: string,
  checked: boolean,
  disabled: boolean,
  changed: typeof TaskViewEditorMessage.Type,
  hint?: string,
) {
  return Field(h, {
    key: label,
    label,
    hint,
    disabled,
    kind: "checkbox",
    control: (field) => Checkbox(h, { field, key: label, checked, onToggle: () => changed }),
  });
}

export const TaskViewEditorNoDeps = Html.component({
  name: "TaskViewEditor",
  props: TaskViewEditorProps,
  model: TaskViewEditorModel,
  message: TaskViewEditorMessage,
  events: TaskViewEditorEvents,
  restore: false,
}).make({
  init: ({ props: { view: current, position } }) => {
    const view = isItemStatus(current) ? null : current;

    const fields = {
      name: view?.name ?? "",
      groupBy: view?.groupBy ?? "member",
      layout: view?.layout ?? "columns",
      sort: view?.sort ?? "manual",
      settled: view?.settled ?? false,
      range: view?.range ?? "today",
      filter: view?.filter ?? defaultFilter,
    };

    return {
      ...fields,
      opened: draftText(fields),
      asking: false,
      position: view?.position ?? position,
      initialVersion: view?.version ?? null,
      conflictVersion: null,
      deleted: false,
      busy: false,
      confirming: false,
      removing: null,
      error: null,
    };
  },
  update: {
    UpdatedName: ($, { name }) => $.evolve({ name }),
    PickedGrouping: ($, { groupBy }) => $.evolve({ groupBy }),
    PickedLayout: ($, { layout }) => $.evolve({ layout }),
    PickedSort: ($, { sort }) => $.evolve({ sort }),
    PickedRange: ($, { range }) => $.evolve({ range }),
    ToggledMemberFilter: ($) => {
      const { filter } = $.model;

      return $.evolve({ filter: { ...filter, members: filter.members === null ? [] : null } });
    },
    ToggledPartFilter: ($) => {
      const { filter } = $.model;

      return $.evolve({
        filter: { ...filter, partsOfDay: filter.partsOfDay === null ? [] : null },
      });
    },
    PickedMembers: ($, { members }) => $.evolve({ filter: { ...$.model.filter, members } }),
    PickedParts: ($, { parts }) => $.evolve({ filter: { ...$.model.filter, partsOfDay: parts } }),
    ToggledSettled: ($) =>
      $.model.settled
        ? $.evolve({ settled: false })
        : $.evolve({ settled: true, filter: { ...$.model.filter, showCompleted: true } }),
    ToggledVisibility: ($, { name }) =>
      $.evolve({
        filter: { ...$.model.filter, [name]: !$.model.filter[name] },
        settled: name === "showCompleted" ? false : $.model.settled,
      }),
    RequestedCloseDialog: ($) => {
      const { busy, deleted, removing } = $.model;

      if (busy) return $.model;
      const gone = deleted || ($.props.view === "deleted" && removing === null);

      return !gone && draftText($.model) !== $.model.opened
        ? $.evolve({ asking: true })
        : $.emit(TaskViewEditorEvents.RequestedClose());
    },
    ClickedCancel: ($) => ($.model.busy ? $.model : $.emit(TaskViewEditorEvents.RequestedClose())),
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    ClickedDiscard: ($) => $.evolve({ asking: false }).emit(TaskViewEditorEvents.RequestedClose()),
    RequestedOpenDeleteDialog: ($) => $.evolve({ confirming: true }),
    RequestedCloseDeleteDialog: ($) => $.evolve({ confirming: false }),
    SubmittedView: ($) => {
      const {
        busy,
        deleted,
        initialVersion,
        conflictVersion,
        name,
        groupBy,
        layout,
        sort,
        range,
        settled,
        filter,
        position,
      } = $.model;

      const { view } = $.props;

      if (busy || deleted || isItemStatus(view)) return $.model;

      if (conflictVersion !== null && view?.version === conflictVersion) return $.model;

      if (name.trim() === "") return $.evolve({ error: "Enter a view name." });

      if (filter.members?.length === 0 && !filter.includeUnassigned) {
        return $.evolve({ error: "Choose at least one member or include unassigned tasks." });
      }

      if (filter.partsOfDay?.length === 0) {
        return $.evolve({ error: "Choose at least one part of the day" });
      }

      const original =
        view === null
          ? null
          : {
              id: view.id,
              version: conflictVersion === null ? (initialVersion ?? view.version) : view.version,
            };

      return $.evolve({ busy: true, error: null }).run(
        SaveView.make({
          original,
          details: {
            name: name.trim(),
            groupBy,
            layout,
            sort,
            range,
            settled,
            filter,
            position: view?.position ?? position,
          },
        }).pipe(
          Command.match({
            onSuccess: (view) => TaskViewEditorMessage.SucceededSaveView({ view }),
            onFailure: (error) =>
              TaskViewEditorMessage.FailedViewWrite({ error, version: original?.version ?? null }),
          }),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    ConfirmedDelete: ($) => {
      const { view } = $.props;

      const { busy, confirming, deleted, initialVersion, conflictVersion } = $.model;

      if (view === null || isItemStatus(view) || busy || deleted || !confirming) return $.model;

      if (view.version === conflictVersion) return $.model;

      const version = conflictVersion === null ? (initialVersion ?? view.version) : view.version;

      return $.evolve({ busy: true, confirming: false, removing: view.name, error: null }).run(
        DeleteView.make({ id: view.id, version }).pipe(
          Command.match({
            onSuccess: () => TaskViewEditorMessage.SucceededDeleteView({ viewId: view.id }),
            onFailure: (error) => TaskViewEditorMessage.FailedViewWrite({ error, version }),
          }),
          Command.afterRefetch("5 seconds"),
        ),
      );
    },
    SucceededSaveView: ($, { view }) =>
      $.emit(
        $.props.view === null
          ? TaskViewEditorEvents.Created({ viewId: view.id })
          : TaskViewEditorEvents.RequestedClose(),
      ),
    SucceededDeleteView: ($, { viewId }) => $.emit(TaskViewEditorEvents.Deleted({ viewId })),
    FailedViewWrite: ($, { error, version }) =>
      Match.valueTags(error, {
        Conflict: () => $.evolve({ busy: false, removing: null, conflictVersion: version }),
        Deleted: () => $.evolve({ busy: false, removing: null, deleted: true }),
        Rejected: ({ reason }) => $.evolve({ busy: false, removing: null, error: reason }),
      }),
  },
  view: (h, model) => {
    const { view: current, members } = h.props;

    const { busy, confirming, conflictVersion, error, name, groupBy, layout, sort, range, filter } =
      model;

    const view = isItemStatus(current) ? null : current;
    const { removing } = model;
    const deleted = model.deleted || (current === "deleted" && removing === null);

    const writeDisabled =
      busy ||
      current === "unavailable" ||
      (conflictVersion !== null && view?.version === conflictVersion);

    const conflictNotice =
      conflictVersion === null
        ? null
        : "This view changed on another device. Save again to replace it with your changes, or Cancel to keep theirs.";

    const notice =
      current === "unavailable" ? "Couldn’t load this view." : (error ?? conflictNotice);

    const nameField = Field(h, {
      key: "name",
      label: "View name",
      control: (field) =>
        Input(h, {
          field,
          value: name,
          required: true,
          readOnly: busy,
          onInput: (name) => TaskViewEditorMessage.UpdatedName({ name }),
        }),
    });

    const groupField = picker(
      h,
      "Group by",
      groupBy,
      [
        ["member", "Person"],
        ["partOfDay", "Time of day"],
        ["due", "Due date"],
        ["none", "No grouping"],
      ],
      busy,
      (groupBy) => TaskViewEditorMessage.PickedGrouping({ groupBy }),
    );

    const layoutField = picker(
      h,
      "Layout",
      layout,
      [
        ["columns", "Columns"],
        ["list", "List"],
      ],
      busy,
      (layout) => TaskViewEditorMessage.PickedLayout({ layout }),
    );

    const sortField = picker(
      h,
      "Sort by",
      sort,
      [
        ["manual", "Manual"],
        ["due", "Due date"],
        ["title", "Title"],
      ],
      busy,
      (sort) => TaskViewEditorMessage.PickedSort({ sort }),
    );

    const rangeField = picker(
      h,
      "Date range",
      range,
      [
        ["today", "Today"],
        ["week", "This week"],
      ],
      busy,
      (range) => TaskViewEditorMessage.PickedRange({ range }),
    );

    const settledField = tick(
      h,
      "Settle checked-off chores",
      model.settled,
      busy,
      TaskViewEditorMessage.ToggledSettled(),
      "Checked-off chores move to the bottom",
    );

    const memberFilter = tick(
      h,
      "Only selected members",
      filter.members !== null,
      busy,
      TaskViewEditorMessage.ToggledMemberFilter(),
    );

    const partFilter = tick(
      h,
      "Only selected parts of day",
      filter.partsOfDay !== null,
      busy,
      TaskViewEditorMessage.ToggledPartFilter(),
    );

    const partChips =
      filter.partsOfDay !== null &&
      MultiChips(h, {
        key: "parts",
        label: "Parts of day",
        values: filter.partsOfDay,
        options: partsOfDay.map(([value, label]) => ({ value, label, disabled: busy })),
        onChange: (parts) => TaskViewEditorMessage.PickedParts({ parts }),
      });

    const visibilityFields = visibility.map(([name, label]) =>
      tick(h, label, filter[name], busy, TaskViewEditorMessage.ToggledVisibility({ name })),
    );

    const filters = Stack(h, {
      element: h.fieldset.key("filters"),
      children: [
        Text(h, { element: h.legend, strong: true, children: ["Filters"] }),
        memberFilter,
        filter.members === null
          ? null
          : Field(h, {
              key: "members",
              kind: "group",
              label: "Selected members",
              labelHidden: true,
              disabled: busy,
              hint: "For up-for-grabs tasks only, select no one and include unassigned tasks.",
              control: (field) =>
                MultiChips(h, {
                  field,
                  values: filter.members ?? [],
                  options: memberOptions(members, busy),
                  onChange: (members) => TaskViewEditorMessage.PickedMembers({ members }),
                }),
            }),
        partFilter,
        partChips,
        visibilityFields,
      ],
    });

    const removedName = view?.name ?? removing;

    const deleteDialog =
      !deleted &&
      removedName !== null &&
      ConfirmDialog(h, {
        open: confirming && h.props.open !== false,
        title: "Delete view?",
        message: `“${removedName}” will be removed from the household board.`,
        confirm: { label: "Confirm delete", onPress: TaskViewEditorMessage.ConfirmedDelete() },
        onCancel: TaskViewEditorMessage.RequestedCloseDeleteDialog(),
        onOpen: TaskViewEditorMessage.RequestedOpenDeleteDialog(),
        trigger: (part) =>
          Button(h, { label: "Delete view", variant: "danger", disabled: writeDisabled, part }),
      });

    const deletedAlert =
      deleted &&
      Alert(h, { tone: "danger", live: true, message: "This view was deleted on another device." });

    const discardQuestion = DiscardQuestion(h, {
      open: model.asking && h.props.open !== false,
      onKeep: TaskViewEditorMessage.ClickedKeepEditing(),
      onDiscard: TaskViewEditorMessage.ClickedDiscard(),
    });

    return Dialog(h, {
      open: h.props.open !== false,
      triggerId: h.props.triggerId,
      title: current === null ? "Add view" : "Edit view",
      onClose: TaskViewEditorMessage.RequestedCloseDialog(),
      onSubmit: TaskViewEditorMessage.SubmittedView(),
      children: deleted
        ? [deletedAlert, discardQuestion]
        : [
            nameField,
            Grid(h, {
              minColumn: "medium",
              children: [groupField, layoutField, sortField, rangeField],
            }),
            settledField,
            filters,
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
                onPress: TaskViewEditorMessage.ClickedCancel(),
              }),
              Button(h, {
                key: "save",
                label: "Save view",
                variant: "primary",
                type: "submit",
                pending: busy,
                disabled: writeDisabled,
              }),
            ],
    });
  },
});

export const TaskViewEditor = TaskViewEditorNoDeps.pipe(
  Component.provide(
    Layer.merge(SaveView.layer, DeleteView.layer).pipe(Layer.provide(TasksApi.layer)),
  ),
);
