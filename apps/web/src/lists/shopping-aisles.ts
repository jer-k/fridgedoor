import {
  GroupedSharedList,
  ListAisle,
  ListAisleOrder,
  ListId,
  ListItem,
  ListItemAssignment,
  ListName,
} from "@fridgedoor/domain/lists";
import { Effect, Layer, Match, Option, Predicate, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { GetGroupedList } from "../queries/lists.ts";
import { ListsApi } from "../services/api.ts";
import { itemControl, listItems } from "./list-items.ts";

const Editor = UiSchema.TaggedEnum({
  Create: { name: Schema.String, id: Schema.NullOr(ListId) },
  Rename: { name: Schema.String, id: ListId, version: ListId },
  Delete: { id: ListId, version: ListId },
  Move: { itemId: ListId, ...ListItemAssignment.fields },
});

export { Editor as AisleEditor };

const Reorder = Schema.TaggedStruct("Reorder", ListAisleOrder.fields);

const AisleWrite = Schema.Union([Editor, Reorder]);

const Direction = Schema.Literals(["up", "down"]);

const Message = UiSchema.TaggedEnum({
  ClickedGrouping: {},
  ClickedRetry: {},
  ClickedManage: {},
  OpenedEditor: { listId: ListId, editor: Editor },
  ChangedName: { name: Schema.String },
  ChangedDestination: { aisleId: Schema.NullOr(ListId) },
  ClickedCancel: {},
  DiscardedRemovedDraft: { listId: ListId },
  SubmittedEditor: {},
  ClickedReorder: { listId: ListId, aisleId: ListId, version: ListId, direction: Direction },
  ClickedItem: { listId: ListId, item: ListItem },
  SettledAisleWrite: {
    listId: ListId,
    write: AisleWrite,
    outcome: Schema.Literals(["saved", "changed", "uncertain"]),
  },
  LostEditorTrigger: {},
});

export { Message as ShoppingAislesMessage };

const Events = UiSchema.TaggedEnum({ ClickedItem: { listId: ListId, item: ListItem } });

const ShoppingView = Schema.Struct({
  listId: ListId,
  managing: Schema.Boolean,
  editor: Schema.NullOr(Editor),
  busy: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
  status: Schema.NullOr(Schema.String),
});

type ShoppingView = typeof ShoppingView.Type;

type Editor = typeof Editor.Type;

type AisleWrite = typeof AisleWrite.Type;

const AddButton = Html.ref("AddAisle", "button");

const ManageButton = Html.ref("ManageAisles", "button");

const NameInput = Html.ref("AisleName", "input");

const Destination = Html.ref("AisleDestination", "select");

const CancelButton = Html.ref("CancelAisleEditor", "button");

const renameButton = (id: string) => Html.ref(`rename-aisle:${id}`, "button");

const deleteButton = (id: string) => Html.ref(`delete-aisle:${id}`, "button");

const moveButton = (id: string) => Html.ref(`move-item:${id}`, "button");

const hasWork = (view: ShoppingView) => view.editor !== null || view.busy;

const isListName = Schema.is(ListName);

function replaceView(views: readonly ShoppingView[], view: ShoppingView) {
  return views.map((current) => (current.listId === view.listId ? view : current));
}

function findItem(list: GroupedSharedList, itemId: string) {
  return (
    list.unassigned.find(({ id }) => id === itemId) ??
    list.aisles.flatMap(({ items }) => items).find(({ id }) => id === itemId)
  );
}

function refreshEditor(editor: Editor, list: GroupedSharedList): Editor | undefined {
  if (Editor.is("Create")(editor)) return editor;

  if (Editor.is("Move")(editor)) {
    const item = findItem(list, editor.itemId);

    if (!item) return undefined;

    return item.assignmentVersion === editor.assignmentVersion
      ? editor
      : { ...editor, assignmentVersion: item.assignmentVersion };
  }

  const aisle = list.aisles.find(({ id }) => id === editor.id);

  if (!aisle) return undefined;

  return aisle.version === editor.version ? editor : { ...editor, version: aisle.version };
}

function aisleLabels(aisles: readonly ListAisle[]) {
  const totals = new Map<string, number>();
  const seen = new Map<string, number>();

  for (const { name } of aisles) totals.set(name, (totals.get(name) ?? 0) + 1);

  return new Map(
    aisles.map(({ id, name }) => {
      const count = (seen.get(name) ?? 0) + 1;
      seen.set(name, count);

      return [
        id,
        name === "Unassigned" || (totals.get(name) ?? 0) > 1 ? `${name} (aisle ${count})` : name,
      ];
    }),
  );
}

type PreparedWrite = AisleWrite &
  (
    | { readonly _tag: Exclude<AisleWrite["_tag"], "Create"> }
    | { readonly _tag: "Create"; readonly id: string }
  );

function writeAisle(api: ListsApi["Service"]["lists"], listId: string, write: PreparedWrite) {
  return Match.value(write).pipe(
    Match.tagsExhaustive({
      Create: ({ id, name }) => api.createAisle({ params: { listId }, payload: { id, name } }),
      Rename: ({ id, name, version }) =>
        api.updateAisle({
          params: { listId, aisleId: id },
          payload: { name, version },
        }),
      Delete: ({ id, version }) =>
        api.removeAisle({
          params: { listId, aisleId: id },
          query: { version },
        }),
      Move: ({ itemId, aisleId, assignmentVersion }) =>
        api.assignItemAisle({
          params: { listId, itemId },
          payload: { aisleId, assignmentVersion },
        }),
      Reorder: ({ aisleIds, version }) =>
        api.reorderAisles({
          params: { listId },
          payload: { aisleIds, version },
        }),
    }),
    Effect.asVoid,
  );
}

function writeIsVisible(list: GroupedSharedList, write: AisleWrite) {
  return Match.value(write).pipe(
    Match.tagsExhaustive({
      Create: (write) => list.aisles.some(({ id }) => id === write.id),
      Rename: (write) => list.aisles.find(({ id }) => id === write.id)?.name === write.name,
      Delete: (write) => !list.aisles.some(({ id }) => id === write.id),
      Move: (write) => findItem(list, write.itemId)?.aisleId === write.aisleId,
      Reorder: ({ aisleIds }) =>
        list.aisles.length === aisleIds.length &&
        list.aisles.every(({ id }, index) => id === aisleIds[index]),
    }),
  );
}

class RefreshAisles extends Command.Service<RefreshAisles>()("lists/RefreshAisles", {
  args: { listId: ListId },
  invalidates: (params) => [GetGroupedList.entry(params)],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class WriteAisles extends Command.Service<WriteAisles>()("lists/WriteAisles", {
  args: { listId: ListId, write: AisleWrite },
  success: Message,
  invalidates: ({ listId }) => [GetGroupedList.entry({ listId })],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      ({ lists }) =>
        ({ listId, write: requested }) =>
          Effect.suspend(() => {
            const write = Editor.is("Create")(requested)
              ? { ...requested, id: requested.id ?? SecureRandom.uuidV4Unsafe() }
              : requested;

            const settled = (outcome: "saved" | "changed" | "uncertain") =>
              Message.SettledAisleWrite({ listId, write, outcome });

            return writeAisle(lists, listId, write).pipe(
              Effect.timeout("8 seconds"),
              Effect.matchEffect({
                onSuccess: () => Effect.succeed(settled("saved")),
                onFailure: (error) =>
                  Predicate.isTagged("Conflict")(error) || Predicate.isTagged("NotFound")(error)
                    ? Effect.succeed(settled("changed"))
                    : lists.getGrouped({ params: { listId } }).pipe(
                        Effect.timeout("8 seconds"),
                        Effect.match({
                          onSuccess: (list) =>
                            settled(writeIsVisible(list, write) ? "saved" : "uncertain"),
                          onFailure: () => settled("uncertain"),
                        }),
                      ),
              }),
            );
          }),
    ),
  );
}

const savedMessage = {
  Create: "Aisle added.",
  Rename: "Aisle renamed.",
  Delete: "Aisle deleted. Any items in it are now Unassigned.",
  Move: "Item moved.",
  Reorder: "Aisle order saved.",
};

const staleOrder =
  "The aisle order changed. Review the current order before moving an aisle again.";

const staleEdit = "The aisle or item changed. Review its current details before trying again.";

const isReorder = Predicate.isTagged("Reorder");

function writeError(write: AisleWrite, outcome: "saved" | "changed" | "uncertain") {
  if (outcome === "saved") return null;

  if (Editor.is("Create")(write)) {
    return outcome === "changed"
      ? "This aisle could not be created. Review the aisles and try again."
      : "The aisle may already be saved. Retry adding it or discard the draft.";
  }

  if (outcome === "uncertain") {
    return "Couldn’t confirm the change. Review the current aisles before trying again.";
  }

  return isReorder(write) ? staleOrder : staleEdit;
}

function focusEditorTrigger(editor: Editor, saved: boolean) {
  const ref = Editor.match(editor, {
    Create: () => AddButton,
    Rename: ({ id }) => renameButton(id),
    Delete: ({ id }) => (saved ? ManageButton : deleteButton(id)),
    Move: ({ itemId }) => (saved ? itemControl(itemId) : moveButton(itemId)),
  });

  return HtmlCommand.focus(ref, ({ found }) =>
    found ? Component.noop : Message.LostEditorTrigger(),
  );
}

function focusEditor(editor: Editor) {
  const done = () => Component.noop;

  return Editor.match(editor, {
    Create: () => HtmlCommand.focus(NameInput, done),
    Rename: () => HtmlCommand.focus(NameInput, done),
    Delete: () => HtmlCommand.focus(CancelButton, done),
    Move: () => HtmlCommand.focus(Destination, done),
  });
}

function aisleButton(
  h: Html.H<typeof Message.Type>,
  name: string,
  message: typeof Message.Type,
  blocked = false,
) {
  return h
    .button(name)
    .class("lists-button")
    .attrs({
      type: "button",
      "aria-disabled": blocked ? "true" : undefined,
    })
    .on("click", message);
}

function editorForm(
  h: Html.H<typeof Message.Type>,
  editor: Editor,
  busy: boolean,
  fresh: boolean,
  list: GroupedSharedList | undefined,
  labels: ReadonlyMap<string, string>,
  error: string | null,
) {
  const move = Editor.is("Move")(editor) ? editor : undefined;
  const item = move && list ? findItem(list, move.itemId) : undefined;
  const aisle = "version" in editor ? list?.aisles.find(({ id }) => editor.id === id) : undefined;

  const retryCreate = Editor.is("Create")(editor) && editor.id !== null;
  const destinationMissing = move && move.aisleId !== null && !labels.has(move.aisleId);
  const missingSubject = list !== undefined && (move ? !item : "version" in editor && !aisle);

  const context = Editor.match(editor, {
    Create: () => null,
    Rename: () => aisle && `Currently named “${aisle.name}”.`,
    Delete: () =>
      aisle &&
      `Delete “${aisle.name}”? Items in this aisle will stay on the list under Unassigned.`,
    Move: () => item && `${item.text} is in ${labels.get(item.aisleId ?? "") ?? "Unassigned"}.`,
  });

  const submit = Editor.match(editor, {
    Create: () => (retryCreate ? "Retry adding aisle" : "Create aisle"),
    Rename: () => "Save aisle name",
    Delete: () => "Confirm delete aisle",
    Move: () => "Move item",
  });

  return h.form
    .class("lists-form lists-aisle-editor")
    .on("submit", Message.SubmittedEditor())
    .children(
      context && h.p(context),
      "name" in editor &&
        h.label.children(
          "Aisle name",
          h.input
            .ref(NameInput)
            .attrs({
              maxlength: "120",
              readonly: busy || retryCreate ? "" : undefined,
            })
            .value(editor.name)
            .on("input", ({ value }) => Message.ChangedName({ name: value })),
        ),
      move &&
        h.label.children(
          "Destination aisle",
          h.select
            .ref(Destination)
            .disabled(busy || missingSubject)
            .value(move.aisleId ?? "")
            .on("change", ({ value }) => Message.ChangedDestination({ aisleId: value || null }))
            .children(
              h.option.attr("value", "").children("Unassigned"),
              destinationMissing &&
                h.option
                  .attr("value", move.aisleId ?? "")
                  .disabled(true)
                  .children("Aisle no longer available"),
              list?.aisles.map(({ id }) =>
                h.option.key(id).attr("value", id).children(labels.get(id)),
              ),
            ),
        ),
      missingSubject
        ? h.p
            .class("lists-error")
            .attr("role", "alert")
            .children("This aisle or item is no longer on the list.")
        : error && h.p.class("lists-error").attr("role", "alert").children(error),
      h.div.class("lists-actions").children(
        h.button
          .class(
            Editor.is("Delete")(editor)
              ? "lists-button lists-danger"
              : "lists-button lists-primary",
          )
          .attrs({
            type: "submit",
            "aria-disabled":
              busy || !fresh || missingSubject || destinationMissing ? "true" : undefined,
          })
          .children(busy ? "Saving…" : submit),
        h.button
          .ref(CancelButton)
          .class("lists-button")
          .attr("type", "button")
          .disabled(busy)
          .on("click", Message.ClickedCancel())
          .children(retryCreate ? "Discard aisle draft" : "Cancel"),
      ),
    );
}

function manageAisles(
  h: Html.H<typeof Message.Type>,
  list: GroupedSharedList,
  labels: ReadonlyMap<string, string>,
  blocked: boolean,
) {
  return h.ol
    .class("lists-aisle-order")
    .attr("aria-label", "Aisle order")
    .children(
      list.aisles.map(({ id, name, version }, index) => {
        const label = labels.get(id) ?? name;

        const reorder = (direction: typeof Direction.Type, boundary: boolean) =>
          aisleButton(
            h,
            direction === "up" ? "Move up" : "Move down",
            Message.ClickedReorder({
              listId: list.id,
              aisleId: id,
              version: list.aislesVersion,
              direction,
            }),
            blocked || boundary,
          ).attr("aria-label", `Move ${label} ${direction}`);

        return h.li.key(id).children(
          h.span(label),
          h.div.class("lists-actions").children(
            reorder("up", index === 0),
            reorder("down", index === list.aisles.length - 1),
            aisleButton(
              h,
              "Rename",
              Message.OpenedEditor({
                listId: list.id,
                editor: Editor.Rename({ id, version, name }),
              }),
              blocked,
            )
              .ref(renameButton(id))
              .attr("aria-label", `Rename ${label}`),
            aisleButton(
              h,
              "Delete",
              Message.OpenedEditor({
                listId: list.id,
                editor: Editor.Delete({ id, version }),
              }),
              blocked,
            )
              .ref(deleteButton(id))
              .attr("aria-label", `Delete ${label}`),
          ),
        );
      }),
    );
}

function groupedItems(
  h: Html.H<typeof Message.Type>,
  list: GroupedSharedList,
  labels: ReadonlyMap<string, string>,
  pendingItems: readonly string[],
  checkable: boolean,
  placementBlocked: boolean,
) {
  const sections = [
    ...list.aisles.map(({ id, name, items }) => ({
      key: `aisle:${id}`,
      name: labels.get(id) ?? name,
      items,
    })),
    { key: "unassigned", name: "Unassigned", items: list.unassigned },
  ];

  return h.div.class("lists-aisle-groups").children(
    list.aisles.length > 0 &&
      sections.every(({ items }) => items.length === 0) &&
      h.p.class("lists-empty").children("This list is empty. Your aisles are still saved."),
    sections.map(({ key, name, items }) =>
      h.section
        .key(key)
        .class("lists-aisle")
        .attr("aria-label", name)
        .children(
          h.h3(name),
          items.length === 0
            ? h.p.class("lists-empty").children("No items in this aisle.")
            : listItems(
                h,
                list.id,
                name,
                items,
                (id) => !checkable || pendingItems.includes(id),
                (item) => Message.ClickedItem({ listId: list.id, item }),
                list.aisles.length > 0
                  ? (item) =>
                      aisleButton(
                        h,
                        "Move",
                        Message.OpenedEditor({
                          listId: list.id,
                          editor: Editor.Move({
                            itemId: item.id,
                            aisleId: item.aisleId,
                            assignmentVersion: item.assignmentVersion,
                          }),
                        }),
                        placementBlocked,
                      )
                        .ref(moveButton(item.id))
                        .attr("aria-label", `Move ${item.text}`)
                  : undefined,
              ),
        ),
    ),
  );
}

export const ShoppingAislesNoDeps = Html.component({
  name: "ShoppingAisles",
  props: Schema.Struct({
    listId: ListId,
    availableIds: Schema.NullOr(Schema.Array(ListId)),
    visible: Schema.Boolean,
    pendingItems: Schema.Array(ListId),
  }),
  slots: ["flat"],
  model: Schema.Struct({ views: Schema.Array(ShoppingView) }),
  message: Message,
  events: Events,
  restore: false,
  queries: {
    grouped: {
      query: GetGroupedList,
      args: ({ props, model }) =>
        props.visible && model.views.some(({ listId }) => listId === props.listId)
          ? { listId: props.listId }
          : undefined,
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({ views: [] }),
  update: ($, message) => {
    const { listId, visible, availableIds, pendingItems } = $.props;
    const { views } = $.model;
    const view = views.find((current) => current.listId === listId);
    const result = $.queries.grouped;

    const grouped =
      AsyncResult.isSuccess(result) && result.value.id === listId ? result.value : undefined;

    const fresh = Boolean(visible && grouped && !result.waiting);

    if (Message.is("SettledAisleWrite")(message)) {
      const target = views.find((current) => current.listId === message.listId);

      if (!target) return $.model;

      const { write, outcome } = message;
      const saved = outcome === "saved";

      const editor =
        isReorder(write) || saved
          ? null
          : Editor.is("Create")(write) && outcome === "changed"
            ? { ...write, id: null }
            : grouped && fresh && target.listId === listId
              ? (refreshEditor(write, grouped) ?? write)
              : write;

      const next = $.evolve({
        views: replaceView(views, {
          ...target,
          editor,
          busy: false,
          error: writeError(write, outcome),
          status: saved ? savedMessage[write._tag] : null,
        }),
      });

      return saved && target.editor && visible && target.listId === listId
        ? next.run(focusEditorTrigger(target.editor, true))
        : next;
    }

    if (Message.is("DiscardedRemovedDraft")(message)) {
      const target = views.find((current) => current.listId === message.listId);

      return target && !target.busy && availableIds?.includes(message.listId) === false
        ? $.evolve({ views: views.filter((current) => current !== target) })
        : $.model;
    }

    if (!visible) return $.model;

    if (Message.is("ClickedGrouping")(message)) {
      if (view && hasWork(view)) return $.model;

      return $.evolve({
        views: view
          ? views.filter((current) => current !== view)
          : [
              ...views,
              { listId, managing: false, editor: null, busy: false, error: null, status: null },
            ],
      });
    }

    if (!view) return $.model;

    const patch = (change: Partial<ShoppingView>) =>
      $.evolve({ views: replaceView(views, { ...view, ...change }) });

    const canOpen = fresh && !hasWork(view);
    const { editor } = view;

    return Match.value(message).pipe(
      Match.tagsExhaustive({
        ClickedRetry: () => $.run(RefreshAisles.make({ listId })),
        ClickedManage: () =>
          canOpen ? patch({ managing: !view.managing, error: null, status: null }) : $.model,
        OpenedEditor: ({ listId: openedList, editor: opened }) =>
          canOpen && openedList === listId
            ? patch({ editor: opened, error: null, status: null }).run(focusEditor(opened))
            : $.model,
        ChangedName: ({ name }) =>
          !view.busy &&
          (Editor.is("Rename")(editor) || (Editor.is("Create")(editor) && editor.id === null))
            ? patch({ editor: { ...editor, name } })
            : $.model,
        ChangedDestination: ({ aisleId }) =>
          !view.busy && Editor.is("Move")(editor)
            ? patch({ editor: { ...editor, aisleId } })
            : $.model,
        ClickedCancel: () =>
          editor && !view.busy
            ? patch({ editor: null, error: null }).run(focusEditorTrigger(editor, false))
            : $.model,
        LostEditorTrigger: () => $.run(HtmlCommand.focus(AddButton, () => Component.noop)),
        ClickedItem: ({ listId: itemList, item }) =>
          grouped && itemList === listId && !pendingItems.includes(item.id)
            ? $.emit(Events.ClickedItem({ listId, item }))
            : $.model,
        SubmittedEditor: () => {
          if (!editor || view.busy || !fresh || !grouped) return $.model;

          if ("name" in editor && !isListName(editor.name)) {
            return patch({ error: "Enter an aisle name of 1–120 characters." }).run(
              HtmlCommand.focus(NameInput, () => Component.noop),
            );
          }

          const current = refreshEditor(editor, grouped);

          if (
            !current ||
            (Editor.is("Move")(editor) &&
              editor.aisleId !== null &&
              !grouped.aisles.some(({ id }) => id === editor.aisleId))
          )
            return $.model;

          if (current !== editor) return patch({ editor: current, error: staleEdit });

          return patch({ busy: true, error: null }).run(
            WriteAisles.make({ listId, write: editor }).pipe(Command.afterRefetch("10 seconds")),
          );
        },
        ClickedReorder: ({ listId: orderedList, aisleId, version, direction }) => {
          if (!canOpen || !grouped || orderedList !== listId) return $.model;

          if (version !== grouped.aislesVersion) return patch({ error: staleOrder });

          const order = grouped.aisles.map(({ id }) => id);
          const index = order.indexOf(aisleId);
          const target = index + (direction === "up" ? -1 : 1);
          const neighbor = order[target];

          if (index < 0 || neighbor === undefined) return $.model;

          order[index] = neighbor;
          order[target] = aisleId;

          return patch({ busy: true, error: null, status: null }).run(
            WriteAisles.make({ listId, write: Reorder.make({ aisleIds: order, version }) }).pipe(
              Command.afterRefetch("10 seconds"),
            ),
          );
        },
      }),
    );
  },
  view: (h, { views }) => {
    const { listId, visible, availableIds, pendingItems } = h.props;
    const view = views.find((current) => current.listId === listId);
    const result = h.queries.grouped;

    const list = Option.exists(AsyncResult.error(result), (error) => error.missing)
      ? undefined
      : Option.getOrUndefined(AsyncResult.value(result));

    const fresh = AsyncResult.isSuccess(result) && !result.waiting;
    const blocked = !fresh || (view !== undefined && hasWork(view));
    const labels = aisleLabels(list?.aisles ?? []);

    return h.div
      .class("lists-shopping")
      .attr("data-prevent-idle", views.some(hasWork) ? "" : undefined)
      .children(
        views.flatMap((current) =>
          hasWork(current) && availableIds?.includes(current.listId) === false
            ? [
                h.div
                  .key(current.listId)
                  .class("lists-form")
                  .children(
                    h.p.attr("role", "status").children("A list with an aisle draft was removed."),
                    current.editor &&
                      "name" in current.editor &&
                      h.label.children(
                        "Draft aisle name",
                        h.input.attr("readonly", "").value(current.editor.name),
                      ),
                    aisleButton(
                      h,
                      "Discard removed aisle draft",
                      Message.DiscardedRemovedDraft({ listId: current.listId }),
                      current.busy,
                    ),
                  ),
              ]
            : [],
        ),
        visible &&
          h.div.class("lists-actions").children(
            aisleButton(
              h,
              "Shop by aisle",
              Message.ClickedGrouping(),
              view !== undefined && hasWork(view),
            ).attr("aria-pressed", view ? "true" : "false"),
            view &&
              aisleButton(
                h,
                "Add aisle",
                Message.OpenedEditor({ listId, editor: Editor.Create({ name: "", id: null }) }),
                blocked,
              ).ref(AddButton),
            view &&
              list &&
              list.aisles.length > 0 &&
              aisleButton(h, "Manage aisles", Message.ClickedManage(), blocked)
                .ref(ManageButton)
                .attr("aria-expanded", view.managing ? "true" : "false"),
          ),
        visible && view
          ? [
              AsyncResult.isInitial(result) &&
                h.p.attr("role", "status").children("Loading aisles…"),
              AsyncResult.isFailure(result) &&
                h.div
                  .class("lists-notice")
                  .children(
                    h.p.attr("role", "alert").children("Couldn’t refresh the aisles."),
                    aisleButton(h, "Retry aisles", Message.ClickedRetry()),
                  ),
              view.status && h.p.attr("role", "status").children(view.status),
              view.editor
                ? editorForm(h, view.editor, view.busy, fresh, list, labels, view.error)
                : view.error && h.p.class("lists-error").attr("role", "alert").children(view.error),
              list && view.managing && manageAisles(h, list, labels, blocked),
              list &&
                groupedItems(h, list, labels, pendingItems, AsyncResult.isSuccess(result), blocked),
            ]
          : h.slots.flat,
      );
  },
});

export const ShoppingAisles = ShoppingAislesNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(GetGroupedList.layer, RefreshAisles.layer, WriteAisles.layer).pipe(
      Layer.provide(ListsApi.layer),
    ),
  ),
);
