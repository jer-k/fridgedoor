import { ListTaskViews } from "#queries/task-board";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { Member } from "@fridgedoor/domain/members";
import { PartOfDay, TaskView, TaskViewDetails } from "@fridgedoor/domain/tasks";
import { Effect, Layer, Match, Schema } from "effect";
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
  ToggledMember: { id: Schema.String },
  ToggledPart: { part: PartOfDay },
  ToggledVisibility: {
    name: Schema.Literals(["includeUnassigned", "showCompleted", "showSkipped"]),
  },
  RequestedCloseDialog: {},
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
  error: Schema.NullOr(Schema.String),
});

type ViewEditorHtml = Html.H<typeof TaskViewEditorMessage.Type>;

function Checkbox(
  h: ViewEditorHtml,
  label: string,
  checked: boolean,
  changed: typeof TaskViewEditorMessage.Type,
  hint?: string,
) {
  return h.label
    .key(label)
    .class("editor-checkbox")
    .children(
      h.input
        .attr("type", "checkbox")
        .attr("aria-description", hint)
        .checked(checked)
        .on("change", changed),
      h.span(
        label,
        hint === undefined
          ? null
          : h.small.class("editor-hint").attr("aria-hidden", "true").children(hint),
      ),
    );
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

    return {
      name: view?.name ?? "",
      groupBy: view?.groupBy ?? "member",
      layout: view?.layout ?? "columns",
      sort: view?.sort ?? "manual",
      settled: view?.settled ?? false,
      range: view?.range ?? "today",
      filter: view?.filter ?? defaultFilter,
      position: view?.position ?? position,
      initialVersion: view?.version ?? null,
      conflictVersion: null,
      deleted: false,
      busy: false,
      confirming: false,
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
    ToggledMember: ($, { id }) => {
      const { filter } = $.model;

      return $.evolve({ filter: { ...filter, members: toggleChoice(filter.members ?? [], id) } });
    },
    ToggledPart: ($, { part }) => {
      const { filter } = $.model;

      return $.evolve({
        filter: { ...filter, partsOfDay: toggleChoice(filter.partsOfDay ?? [], part) },
      });
    },
    ToggledSettled: ($) =>
      $.model.settled
        ? $.evolve({ settled: false })
        : $.evolve({ settled: true, filter: { ...$.model.filter, showCompleted: true } }),
    ToggledVisibility: ($, { name }) =>
      $.evolve({
        filter: { ...$.model.filter, [name]: !$.model.filter[name] },
        settled: name === "showCompleted" ? false : $.model.settled,
      }),
    RequestedCloseDialog: ($) =>
      $.model.busy ? $.model : $.emit(TaskViewEditorEvents.RequestedClose()),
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

      return $.evolve({ busy: true, confirming: false, error: null }).run(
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
        Conflict: () => $.evolve({ busy: false, conflictVersion: version }),
        Deleted: () => $.evolve({ busy: false, deleted: true }),
        Rejected: ({ reason }) => $.evolve({ busy: false, error: reason }),
      }),
  },
  view: (h, model) => {
    const { view: current, members } = h.props;

    const { busy, confirming, conflictVersion, error, name, groupBy, layout, sort, range, filter } =
      model;

    const view = isItemStatus(current) ? null : current;
    const deleted = model.deleted || current === "deleted";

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

    return Dialog(h, {
      key: "editor",
      props: { open: true },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => TaskViewEditorMessage.RequestedCloseDialog(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div(
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("editor-backdrop")),
            dialog.viewport(h.div.class("editor-viewport")).children(
              dialog.popup(h.div.class("editor-panel")).children(
                dialog.title(h.h2).children(current === null ? "Add view" : "Edit view"),
                deleted
                  ? h.div(
                      h.p
                        .attr("role", "alert")
                        .children("This view was deleted on another device."),
                      dialog.close(h.button.class("editor-button")).children("Close"),
                    )
                  : h.form.on("submit", TaskViewEditorMessage.SubmittedView()).children(
                      h.fieldset.disabled(busy).children(
                        h.label.class("editor-field").children(
                          "View name",
                          h.input
                            .attrs({ type: "text", "aria-required": "true" })
                            .value(name)
                            .on("input", ({ value }) =>
                              TaskViewEditorMessage.UpdatedName({ name: value }),
                            ),
                        ),
                        h.div.class("editor-grid").children(
                          EditorSelect(
                            h,
                            "Group by",
                            groupBy,
                            [
                              ["member", "Person"],
                              ["partOfDay", "Time of day"],
                              ["due", "Due date"],
                              ["none", "No grouping"],
                            ],
                            (groupBy) => TaskViewEditorMessage.PickedGrouping({ groupBy }),
                          ),
                          EditorSelect(
                            h,
                            "Layout",
                            layout,
                            [
                              ["columns", "Columns"],
                              ["list", "List"],
                            ],
                            (layout) => TaskViewEditorMessage.PickedLayout({ layout }),
                          ),
                          EditorSelect(
                            h,
                            "Sort by",
                            sort,
                            [
                              ["manual", "Manual"],
                              ["due", "Due date"],
                              ["title", "Title"],
                            ],
                            (sort) => TaskViewEditorMessage.PickedSort({ sort }),
                          ),
                          EditorSelect(
                            h,
                            "Date range",
                            range,
                            [
                              ["today", "Today"],
                              ["week", "This week"],
                            ],
                            (range) => TaskViewEditorMessage.PickedRange({ range }),
                          ),
                        ),
                        Checkbox(
                          h,
                          "Settle checked-off chores",
                          model.settled,
                          TaskViewEditorMessage.ToggledSettled(),
                          "Checked-off chores move to the bottom",
                        ),
                        h.fieldset.children(
                          h.legend("Filters"),
                          Checkbox(
                            h,
                            "Only selected members",
                            filter.members !== null,
                            TaskViewEditorMessage.ToggledMemberFilter(),
                          ),
                          filter.members === null
                            ? null
                            : MemberChoices(h, members, filter.members, (id) =>
                                TaskViewEditorMessage.ToggledMember({ id }),
                              ),
                          filter.members?.length === 0 && filter.includeUnassigned
                            ? h.p("This view will show only up-for-grabs tasks.")
                            : null,
                          Checkbox(
                            h,
                            "Only selected parts of day",
                            filter.partsOfDay !== null,
                            TaskViewEditorMessage.ToggledPartFilter(),
                          ),
                          filter.partsOfDay === null
                            ? null
                            : h.div
                                .class("editor-choices")
                                .children(
                                  partsOfDay.map(([part, label]) =>
                                    EditorChip(
                                      h,
                                      part,
                                      label,
                                      filter.partsOfDay?.includes(part) ?? false,
                                      TaskViewEditorMessage.ToggledPart({ part }),
                                    ),
                                  ),
                                ),
                          visibility.map(([name, label]) =>
                            Checkbox(
                              h,
                              label,
                              filter[name],
                              TaskViewEditorMessage.ToggledVisibility({ name }),
                            ),
                          ),
                        ),
                      ),
                      notice === null
                        ? null
                        : h.p.class("editor-error").attr("role", "alert").children(notice),
                      h.div.class("editor-actions editor-action-groups").children(
                        view === null
                          ? null
                          : h.div.class("editor-destructive-actions").children(
                              ConfirmDelete(h, {
                                kind: "view",
                                name: view.name,
                                open: confirming,
                                busy: writeDisabled,
                                requested: TaskViewEditorMessage.RequestedOpenDeleteDialog(),
                                dismissed: TaskViewEditorMessage.RequestedCloseDeleteDialog(),
                                confirmed: TaskViewEditorMessage.ConfirmedDelete(),
                              }),
                            ),
                        h.div.class("editor-action-pair").children(
                          dialog
                            .close(h.button.class("editor-button"))
                            .disabled(busy)
                            .children("Cancel"),
                          h.button
                            .class("editor-button editor-primary")
                            .attr("type", "submit")
                            .disabled(writeDisabled)
                            .children(busy ? "Saving…" : "Save view"),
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

export const TaskViewEditor = TaskViewEditorNoDeps.pipe(
  Component.provide(
    Layer.merge(SaveView.layer, DeleteView.layer).pipe(Layer.provide(TasksApi.layer)),
  ),
);
