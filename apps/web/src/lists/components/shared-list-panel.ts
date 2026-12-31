import {
  AddListItems,
  ListId,
  ListItem,
  ListItemText,
  ListName,
  SharedList,
} from "@fridgedoor/domain/lists";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Heading } from "#components/ui/heading";
import { HiddenText } from "#components/ui/hidden-text";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { pencil } from "#components/ui/icons/pencil";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { Textarea } from "#components/ui/textarea";
import { GetGroupedList } from "../queries/get-grouped-list.ts";
import { GetSharedList } from "../queries/get-shared-list.ts";
import { ListSharedLists } from "../queries/list-shared-lists.ts";
import { ListsApi } from "#api/services/api";
import { listItems } from "./list-items.ts";
import { ShoppingAisles } from "./shopping-aisles.ts";

export function EmptyLists<M>(h: Html.H<M>, nested = false) {
  const message = [
    Heading(h, { level: 2, size: "subtitle", children: ["No lists yet"] }),
    Text(h, {
      tone: "muted",
      children: ["Create a list for groceries, errands, or anything you share."],
    }),
  ];

  if (nested) return Stack(h, { gap: "xsmall", children: message });

  return Card(h, { children: message });
}

const ItemSlot = Schema.Struct({ listId: ListId, itemId: ListId });

const Message = UiSchema.TaggedEnum({
  RequestedTemplates: {},
  ChangedHolding: { holding: Schema.Boolean },
  ChangedAisleForm: { open: Schema.Boolean },
  ClickedRefresh: {},
  ClickedRename: { list: SharedList },
  UpdatedName: { name: Schema.String },
  ClickedCancelRename: {},
  SubmittedRename: {},
  RenamedList: { listId: ListId },
  FailedRename: { listId: ListId, conflict: Schema.Boolean, reason: Schema.String },
  UpdatedItems: { text: Schema.String },
  ClickedDiscardItems: {},
  ClickedDiscardRemovedDraft: { listId: ListId },
  SubmittedItems: {},
  AddedItems: { listId: ListId },
  FailedAdd: { listId: ListId, retry: Schema.NullOr(AddListItems), reason: Schema.String },
  ClickedItem: { listId: ListId, item: ListItem, fromAisles: Schema.optionalKey(Schema.Boolean) },
  SettledItem: { ...ItemSlot.fields, error: Schema.NullOr(Schema.String) },
});

const Events = UiSchema.TaggedEnum({
  RequestedTemplates: {},
  ChangedHolding: { holding: Schema.Boolean },
});

export { Events as SharedListPanelEvent, Message as SharedListPanelMessage };

const isListName = Schema.is(ListName);

export const invalidListName = "Enter a list name of 1–120 characters.";

const invalidItems = "Enter 1–100 item lines of up to 500 characters each.";

const isItemText = Schema.is(ListItemText);

const ItemsInput = Html.ref("ItemsInput", "textarea");

const RenameInput = Html.ref("RenameInput", "input");

const RenameButton = Html.ref("RenameButton", "button");

const RetryListButton = Html.ref("RetryListButton", "button");

const RenameDraft = Schema.Struct({
  version: Schema.NullOr(ListId),
  name: Schema.String,
  busy: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
});

const ListDraft = Schema.Struct({
  listId: ListId,
  rename: Schema.NullOr(RenameDraft),
  text: Schema.String,
  adding: Schema.Boolean,
  retry: Schema.NullOr(AddListItems),
  addError: Schema.NullOr(Schema.String),
  itemError: Schema.NullOr(Schema.String),
});

function draftFor(
  drafts: readonly (typeof ListDraft.Type)[],
  listId: string,
): typeof ListDraft.Type {
  return (
    drafts.find((draft) => draft.listId === listId) ?? {
      listId,
      rename: null,
      text: "",
      adding: false,
      retry: null,
      addError: null,
      itemError: null,
    }
  );
}

function withDraft(
  drafts: readonly (typeof ListDraft.Type)[],
  listId: string,
  patch: Partial<Omit<typeof ListDraft.Type, "listId">>,
) {
  const draft = { ...draftFor(drafts, listId), ...patch };
  const others = drafts.filter((entry) => entry.listId !== listId);

  return hasDraft(draft) || draft.addError || draft.itemError ? [...others, draft] : others;
}

function hasDraft({ rename, text, adding, retry }: typeof ListDraft.Type) {
  return rename !== null || text !== "" || adding || retry !== null;
}

function sameSlot(slot: typeof ItemSlot.Type, listId: string, itemId: string) {
  return slot.listId === listId && slot.itemId === itemId;
}

const renamedElsewhere =
  "This list was renamed on another device. Review its current name and try again.";

class RefreshList extends Command.Service<RefreshList>()("lists/RefreshList", {
  args: { listId: ListId },
  invalidates: (params) => [GetSharedList.entry(params), GetGroupedList.entry(params)],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class RenameList extends Command.Service<RenameList>()("lists/RenameList", {
  args: { listId: ListId, name: ListName, version: ListId },
  success: Message,
  invalidates: ({ listId }) => [
    ListSharedLists,
    GetSharedList.entry({ listId }),
    GetGroupedList.entry({ listId }),
  ],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) =>
        ({ listId, name, version }) =>
          api.lists.update({ params: { listId }, payload: { name, version } }).pipe(
            Effect.timeout("8 seconds"),
            Effect.match({
              onSuccess: () => Message.RenamedList({ listId }),
              onFailure: (error) => {
                const conflict = Predicate.isTagged("Conflict")(error);

                const reason = conflict
                  ? renamedElsewhere
                  : Predicate.isTagged("NotFound")(error)
                    ? "This list is no longer available."
                    : "The new name may already have been saved. Check the current name before trying again.";

                return Message.FailedRename({ listId, conflict, reason });
              },
            }),
          ),
    ),
  );
}

class AddItems extends Command.Service<AddItems>()("lists/AddItems", {
  args: { listId: ListId, lines: Schema.Array(ListItemText), retry: Schema.NullOr(AddListItems) },
  success: Message,
  invalidates: ({ listId }) => [GetSharedList.entry({ listId }), GetGroupedList.entry({ listId })],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) =>
        ({ listId, lines, retry }) =>
          Effect.suspend(() => {
            const requestId = retry?.requestId ?? SecureRandom.uuidV4Unsafe();

            const payload = retry ?? {
              requestId,
              items: lines.map((text, index) => ({ id: `${requestId}-${index}`, text })),
            };

            return api.lists.addItems({ params: { listId }, payload }).pipe(
              Effect.timeout("8 seconds"),
              Effect.match({
                onSuccess: () => Message.AddedItems({ listId }),
                onFailure: (error) => {
                  if (Predicate.isTagged("NotFound")(error)) {
                    return Message.FailedAdd({
                      listId,
                      retry: null,
                      reason: "This list is no longer available.",
                    });
                  }

                  if (Predicate.isTagged("Conflict")(error)) {
                    return Message.FailedAdd({
                      listId,
                      retry: null,
                      reason: "These items couldn’t be added. Your draft is still here. Try again.",
                    });
                  }

                  return Message.FailedAdd({
                    listId,
                    retry: payload,
                    reason:
                      "These items may already be on the list. You can retry safely or discard this draft.",
                  });
                },
              }),
            );
          }),
    ),
  );
}

export class ToggleItem extends Command.Service<ToggleItem>()("lists/ToggleItem", {
  args: { listId: ListId, item: ListItem },
  success: Message,
  invalidates: ({ listId }) => [GetSharedList.entry({ listId }), GetGroupedList.entry({ listId })],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) =>
        ({ listId, item: { id: itemId, text, checked, version } }) =>
          api.lists
            .updateItem({
              params: { listId, itemId },
              payload: { text, checked: !checked, version },
            })
            .pipe(
              Effect.timeout("8 seconds"),
              Effect.match({
                onSuccess: () => Message.SettledItem({ listId, itemId, error: null }),
                onFailure: (error) =>
                  Message.SettledItem({
                    listId,
                    itemId,
                    error:
                      Predicate.isTagged("Conflict")(error) || Predicate.isTagged("NotFound")(error)
                        ? "This item changed on another device. Check its current state."
                        : "Couldn’t confirm the item change. Check its current state before trying again.",
                  }),
              }),
            ),
    ),
  );
}

function isHolding(drafts: ReadonlyArray<typeof ListDraft.Type>, pending: ReadonlyArray<unknown>) {
  return pending.length > 0 || drafts.some(hasDraft);
}

export const SharedListPanelNoDeps = Html.component({
  name: "SharedListPanel",
  props: Schema.Struct({
    listId: ListId,
    availableIds: Schema.NullOr(Schema.Array(ListId)),
    implicitSelection: Schema.Boolean,
    creating: Schema.Boolean,
  }),
  model: Schema.Struct({
    drafts: Schema.Array(ListDraft),
    pending: Schema.Array(ItemSlot),
    aisleForm: Schema.Boolean,
  }),
  restore: false,
  message: Message,
  events: Events,
  queries: {
    list: {
      query: GetSharedList,
      args: ({ props }) => ({ listId: props.listId }),
      dropPrevious: true,
    },
  },
}).make({
  init: () => ({ drafts: [], pending: [], aisleForm: false }),
  subscriptions: ({ model }) => [
    Subscription.make("holding", [isHolding(model.drafts, model.pending)] as const, ([holding]) =>
      Stream.succeed(Message.ChangedHolding({ holding })),
    ),
  ],
  update: {
    RequestedTemplates: ($) => $.emit(Events.RequestedTemplates()),
    ChangedHolding: ($, { holding }) => $.emit(Events.ChangedHolding({ holding })),
    ChangedAisleForm: ($, { open }) => $.evolve({ aisleForm: open }),
    ClickedRefresh: ($) => $.run(RefreshList.make({ listId: $.props.listId })),
    ClickedRename: ($, { list }) => {
      const { drafts } = $.model;

      if (list.id !== $.props.listId || draftFor(drafts, list.id).rename !== null) return $.model;

      return $.evolve({
        drafts: withDraft(drafts, list.id, {
          rename: { name: list.name, version: list.version, busy: false, error: null },
        }),
      }).run(HtmlCommand.focus(RenameInput, () => Component.noop));
    },
    UpdatedName: ($, { name }) => {
      const { listId } = $.props;
      const { drafts } = $.model;
      const { rename } = draftFor(drafts, listId);

      return rename === null || rename.busy
        ? $.model
        : $.evolve({ drafts: withDraft(drafts, listId, { rename: { ...rename, name } }) });
    },
    ClickedCancelRename: ($) => {
      const { listId } = $.props;
      const { drafts } = $.model;

      return draftFor(drafts, listId).rename?.busy
        ? $.model
        : $.evolve({ drafts: withDraft(drafts, listId, { rename: null }) }).run(
            HtmlCommand.focus(RenameButton, () => Component.noop),
          );
    },
    SubmittedRename: ($) => {
      const { listId } = $.props;
      const { drafts } = $.model;
      const { rename } = draftFor(drafts, listId);
      const { list } = $.queries;

      if (rename === null || rename.busy || !AsyncResult.isSuccess(list)) return $.model;

      if (!isListName(rename.name)) {
        return $.evolve({
          drafts: withDraft(drafts, listId, {
            rename: { ...rename, error: invalidListName },
          }),
        }).run(HtmlCommand.focus(RenameInput, () => Component.noop));
      }

      if (rename.version !== null && rename.version !== list.value.version) {
        return $.evolve({
          drafts: withDraft(drafts, listId, {
            rename: { ...rename, version: null, error: renamedElsewhere },
          }),
        });
      }

      const version = rename.version ?? list.value.version;

      return $.evolve({
        drafts: withDraft(drafts, listId, {
          rename: { ...rename, busy: true, error: null, version },
        }),
      }).run(
        RenameList.make({ listId, name: rename.name, version }).pipe(
          Command.afterRefetch("10 seconds"),
        ),
      );
    },
    RenamedList: ($, { listId }) => {
      const next = $.evolve({ drafts: withDraft($.model.drafts, listId, { rename: null }) });

      return listId === $.props.listId
        ? next.run(HtmlCommand.focus(RenameButton, () => Component.noop))
        : next;
    },
    FailedRename: ($, { listId, conflict, reason }) => {
      const { drafts } = $.model;
      const { rename } = draftFor(drafts, listId);

      return rename === null
        ? $.model
        : $.evolve({
            drafts: withDraft(drafts, listId, {
              rename: {
                ...rename,
                busy: false,
                version: conflict ? null : rename.version,
                error: reason,
              },
            }),
          });
    },
    UpdatedItems: ($, { text }) => {
      const { listId } = $.props;
      const { drafts } = $.model;
      const draft = draftFor(drafts, listId);

      return draft.adding || draft.retry !== null
        ? $.model
        : $.evolve({ drafts: withDraft(drafts, listId, { text, addError: null }) });
    },
    ClickedDiscardRemovedDraft: ($, { listId }) => {
      const draft = draftFor($.model.drafts, listId);

      if (
        $.props.listId === listId ||
        $.props.availableIds?.includes(listId) !== false ||
        draft.adding ||
        draft.rename?.busy
      )
        return $.model;

      return $.evolve({ drafts: $.model.drafts.filter((entry) => entry.listId !== listId) });
    },
    ClickedDiscardItems: ($) => {
      const { listId } = $.props;
      const { drafts } = $.model;
      const { list } = $.queries;

      if (draftFor(drafts, listId).adding) return $.model;

      const canShowInput =
        Option.isSome(AsyncResult.value(list)) &&
        !Option.exists(AsyncResult.error(list), (error) => error.missing);

      return $.evolve({
        drafts: withDraft(drafts, listId, { text: "", retry: null, addError: null }),
      }).run(
        canShowInput
          ? HtmlCommand.focus(ItemsInput, () => Component.noop)
          : HtmlCommand.focus(RetryListButton, () => Component.noop),
      );
    },
    SubmittedItems: ($) => {
      const { listId } = $.props;
      const { drafts } = $.model;
      const { text, adding, retry } = draftFor(drafts, listId);

      const result = $.queries.list;

      if (
        adding ||
        Option.isNone(AsyncResult.value(result)) ||
        Option.exists(AsyncResult.error(result), (error) => error.missing)
      ) {
        return $.model;
      }

      const lines = text
        .split(/\r\n|[\r\n\u0085\u2028\u2029]/u)
        .filter((line) => line.trim() !== "");

      const valid = lines.length >= 1 && lines.length <= 100 && lines.every(isItemText);

      if (!valid) {
        return $.evolve({
          drafts: withDraft(drafts, listId, {
            addError: invalidItems,
          }),
        }).run(HtmlCommand.focus(ItemsInput, () => Component.noop));
      }

      return $.evolve({ drafts: withDraft(drafts, listId, { adding: true, addError: null }) }).run(
        AddItems.make({ listId, lines, retry }),
        HtmlCommand.focus(ItemsInput, () => Component.noop, { preventScroll: true }),
      );
    },
    AddedItems: ($, { listId }) =>
      $.evolve({
        drafts: withDraft($.model.drafts, listId, {
          text: "",
          adding: false,
          retry: null,
          addError: null,
        }),
      }),
    FailedAdd: ($, { listId, retry, reason }) =>
      $.evolve({
        drafts: withDraft($.model.drafts, listId, { adding: false, retry, addError: reason }),
      }),
    ClickedItem: ($, { listId, item, fromAisles }) => {
      const { drafts, pending } = $.model;

      if (
        listId !== $.props.listId ||
        (!fromAisles && !AsyncResult.isSuccess($.queries.list)) ||
        pending.some((slot) => sameSlot(slot, listId, item.id))
      ) {
        return $.model;
      }

      return $.evolve({
        drafts: withDraft(drafts, listId, { itemError: null }),
        pending: [...pending, { listId, itemId: item.id }],
      }).run(ToggleItem.make({ listId, item }).pipe(Command.afterRefetch("10 seconds")));
    },
    SettledItem: ($, { listId, itemId, error }) =>
      $.evolve({
        pending: $.model.pending.filter((slot) => !sameSlot(slot, listId, itemId)),
        drafts:
          error === null ? $.model.drafts : withDraft($.model.drafts, listId, { itemError: error }),
      }),
  },
  view: (h, { drafts, pending, aisleForm }) => {
    const { listId } = h.props;
    const result = h.queries.list;
    const missing = Option.exists(AsyncResult.error(result), (error) => error.missing);
    const list = missing ? undefined : Option.getOrUndefined(AsyncResult.value(result));
    const fresh = AsyncResult.isSuccess(result);
    const { rename, text, adding, retry, addError, itemError } = draftFor(drafts, listId);

    const empty =
      missing &&
      h.props.implicitSelection &&
      h.props.availableIds?.length === 0 &&
      pending.length === 0 &&
      !drafts.some(hasDraft);

    const removedDrafts = drafts
      .filter(
        (draft) =>
          draft.listId !== listId &&
          h.props.availableIds?.includes(draft.listId) === false &&
          hasDraft(draft),
      )
      .map((draft) => {
        const removedName =
          draft.rename &&
          Field(h, {
            key: `removed-name:${draft.listId}`,
            label: "Draft list name",
            control: (field) =>
              Input(h, {
                field,
                value: draft.rename?.name ?? "",
                readOnly: true,
                onInput: (value) => Message.UpdatedName({ name: value }),
              }),
          });

        const removedItems =
          draft.text !== "" &&
          Field(h, {
            key: `removed-items:${draft.listId}`,
            label: "Items from removed list",
            control: (field) =>
              Textarea(h, {
                field,
                value: draft.text,
                rows: 2,
                readOnly: true,
                onInput: (value) => Message.UpdatedItems({ text: value }),
              }),
          });

        const discard = Button(h, {
          label: "Discard removed list draft",
          disabled: draft.adding || draft.rename?.busy === true,
          onPress: Message.ClickedDiscardRemovedDraft({ listId: draft.listId }),
        });

        return Stack(h, {
          gap: "small",
          element: h.div.key(draft.listId),
          children: [
            Text(h, {
              element: h.p.attr("role", "status"),
              children: ["A list with a draft was removed. Copy the text before discarding it."],
            }),
            removedName,
            removedItems,
            Row(h, { children: [discard] }),
          ],
        });
      });

    const retryList = Button(h, {
      iconOnly: true,
      icon: refreshCw,
      label: "Try again to load this list",
      ref: RetryListButton,
      onPress: Message.ClickedRefresh(),
    });

    const listFailure = Alert(h, {
      tone: "danger",
      live: true,
      message: missing ? "This list is no longer available." : "Couldn’t refresh this list.",
      action: retryList,
    });

    const renameButton =
      list &&
      Button(h, {
        iconOnly: true,
        icon: pencil,
        label: "Rename list",
        ref: RenameButton,
        disabled: !fresh,
        keepFocusWhenDisabled: true,
        onPress: Message.ClickedRename({ list }),
      });

    const renameForm = () => {
      if (rename === null) return null;

      const invalid = rename.error === invalidListName;

      const failure =
        rename.error !== null && !invalid
          ? Alert(h, { tone: "danger", live: true, message: rename.error })
          : null;

      const name = Field(h, {
        key: "rename-name",
        label: "List name",
        error: invalid ? invalidListName : undefined,
        control: (field) =>
          Input(h, {
            field,
            ref: RenameInput,
            value: rename.name,
            maxLength: 120,
            readOnly: rename.busy,
            onInput: (value) => Message.UpdatedName({ name: value }),
          }),
      });

      const save = Button(h, {
        label: "Save name",
        variant: "primary",
        type: "submit",
        disabled: !fresh,
        pending: rename.busy,
      });

      const cancel = Button(h, {
        label: "Cancel rename",
        disabled: rename.busy,
        onPress: Message.ClickedCancelRename(),
      });

      return Stack(h, {
        gap: "small",
        element: h.form.on("submit", Message.SubmittedRename()),
        children: [
          name,
          failure,
          HiddenText(h, {
            element: h.p.attr("role", "status"),
            children: [rename.busy ? "Saving…" : ""],
          }),
          Row(h, { gap: "small", children: [cancel, save] }),
        ],
      });
    };

    const addForm = () => {
      if (!list && text === "") return null;

      const invalid = addError === invalidItems;

      const failure =
        addError !== null && !invalid
          ? Alert(h, { tone: "danger", live: true, message: addError })
          : null;

      const items = Field(h, {
        key: "items",
        label: "Add items",
        error: invalid ? invalidItems : undefined,
        control: (field) =>
          Textarea(h, {
            field,
            ref: ItemsInput,
            value: text,
            rows: 2,
            placeholder: "One item per line",
            readOnly: adding || retry !== null,
            onInput: (value) => Message.UpdatedItems({ text: value }),
          }),
      });

      const submit = Button(h, {
        label: retry ? "Retry add" : "Add items",
        variant: h.props.creating || rename !== null || aisleForm ? undefined : "primary",
        type: "submit",
        disabled: list === undefined,
        pending: adding,
      });

      const discard = Button(h, {
        label: retry === null ? "Clear draft" : "Discard draft",
        describedBy: retry === null ? undefined : "lists-add-error",
        onPress: Message.ClickedDiscardItems(),
      });

      return Stack(h, {
        gap: "small",
        element: h.form.on("submit", Message.SubmittedItems()),
        children: [
          items,
          failure && h.div.id("lists-add-error").children(failure),
          HiddenText(h, {
            element: h.p.attr("role", "status"),
            children: [adding ? "Adding…" : ""],
          }),
          Row(h, { gap: "small", children: [submit, !adding && text !== "" && discard] }),
        ],
      });
    };

    const itemFailure = itemError && Alert(h, { tone: "danger", live: true, message: itemError });

    const pendingItems = pending.flatMap((slot) => (slot.listId === listId ? [slot.itemId] : []));

    const content = [
      ...removedDrafts,
      AsyncResult.isInitial(result)
        ? Text(h, { element: h.p.attr("role", "status"), children: ["Loading list…"] })
        : null,
      empty && EmptyLists(h, true),
      !empty && AsyncResult.isFailure(result) ? listFailure : null,
      list &&
        Row(h, {
          grow: "first",
          element: h.header,
          children: [
            Heading(h, { level: 2, size: "subtitle", children: [list.name] }),
            rename === null && renameButton,
          ],
        }),
      renameForm(),
      addForm(),
      itemFailure,
      ShoppingAisles(h, {
        props: {
          listId,
          availableIds: h.props.availableIds,
          visible: list !== undefined,
          pendingItems,
        },
        slots: {
          flat:
            list &&
            (list.items.length === 0
              ? Text(h, { tone: "muted", children: ["This list is empty."] })
              : listItems(
                  h,
                  listId,
                  "Items",
                  list.items,
                  { checkable: fresh, pendingItems },
                  (item) => Message.ClickedItem({ listId, item }),
                )),
        },
        onEmit: {
          RequestedTemplates: () => Message.RequestedTemplates(),
          ChangedForm: Message.ChangedAisleForm,
          ClickedItem: ({ listId, item }) =>
            Message.ClickedItem({ listId, item, fromAisles: true }),
        },
      }),
    ];

    const card = Card(h, { children: content });

    return h.section
      .attrs({
        "aria-label": "Selected list",
        "data-prevent-idle": isHolding(drafts, pending) ? "" : undefined,
      })
      .children(card);
  },
});

export const SharedListPanel = SharedListPanelNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetSharedList.layer,
      RefreshList.layer,
      RenameList.layer,
      AddItems.layer,
      ToggleItem.layer,
    ).pipe(Layer.provide(ListsApi.layer)),
  ),
);
