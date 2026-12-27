import { ListId, ListName } from "@fridgedoor/domain/lists";
import { Effect, Layer, Option, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Head, Router, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlCommand, HtmlSubscription } from "effect/ui/html";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { PageHeader } from "#components/ui/page-header";
import { HiddenText } from "#components/ui/hidden-text";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Tabs } from "#components/ui/tabs";
import { Text } from "#components/ui/text";
import { ListTemplatesDialog } from "../lists/list-templates-dialog.ts";
import { EmptyLists, invalidListName, SharedListPanel } from "../lists/shared-list-panel.ts";
import { ListTemplates } from "../queries/list-templates.ts";
import { GetGroupedList, GetSharedList, ListSharedLists } from "../queries/lists.ts";
import { AppRoute } from "../routes.ts";
import { ListsApi } from "../services/api.ts";
import { HouseholdConnection } from "../services/household-changes.ts";
import "../lists/lists.css";

const Message = UiSchema.TaggedEnum({
  ChangedConnectivity: { online: Schema.Boolean },
  LoadedLists: { ids: Schema.Array(ListId) },
  ReceivedChange: {},
  LostConnection: {},
  ClickedRefresh: {},
  SelectedList: { listId: ListId },
  ClickedNewList: {},
  UpdatedName: { name: Schema.String },
  ClickedDiscardDraft: {},
  SubmittedList: {},
  CreatedList: { listId: ListId },
  CreatedListFromTemplate: { listId: ListId },
  FailedCreateList: { retryId: Schema.NullOr(ListId), reason: Schema.String },
});

const NewListButton = Html.ref("NewList", "button");

const NewListName = Html.ref("NewListName", "input");

const NewListDraft = Schema.Struct({
  name: Schema.String,
  retryId: Schema.NullOr(ListId),
  busy: Schema.Boolean,
  error: Schema.NullOr(Schema.String),
});

const isListName = Schema.is(ListName);

class RefreshLists extends Command.Service<RefreshLists>()("lists/RefreshLists", {
  invalidates: () => [ListSharedLists, GetSharedList, GetGroupedList, ListTemplates],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class CreateList extends Command.Service<CreateList>()("lists/CreateList", {
  args: { name: ListName, retryId: Schema.NullOr(ListId) },
  success: Message,
  invalidates: () => [ListSharedLists],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      (api) =>
        ({ name, retryId }) =>
          Effect.suspend(() => {
            const id = retryId ?? SecureRandom.uuidV4Unsafe();

            return api.lists.create({ payload: { id, name } }).pipe(
              Effect.timeout("8 seconds"),
              Effect.match({
                onSuccess: () => Message.CreatedList({ listId: id }),
                onFailure: (error) =>
                  Predicate.isTagged("Conflict")(error)
                    ? Message.FailedCreateList({
                        retryId: null,
                        reason: "This list could not be created. Try creating it again.",
                      })
                    : Message.FailedCreateList({
                        retryId: id,
                        reason:
                          "The list may already exist. You can retry safely or discard this draft.",
                      }),
              }),
            );
          }),
    ),
  );
}

export const ListsPageNoDeps = Html.component({
  name: "ListsPage",
  props: Schema.Struct({ route: AppRoute.subset(["Lists"]) }),
  model: Schema.Struct({
    online: Schema.Boolean,
    disconnected: Schema.Boolean,
    initialListId: Schema.NullOr(ListId),
    draft: Schema.NullOr(NewListDraft),
  }),
  restore: false,
  message: Message,
  queries: {
    lists: {
      query: ListSharedLists,
      args: () => ({}),
      onChange: (result) =>
        AsyncResult.isSuccess(result) && !result.waiting
          ? Message.LoadedLists({ ids: result.value.map(({ id }) => id) })
          : undefined,
    },
  },
  children: ($) => {
    const { search } = $.props.route;
    const selected = search.list ?? $.model.initialListId;
    const result = $.queries.lists;

    return {
      panel:
        selected !== null &&
        Component.child(SharedListPanel, {
          key: "panel",
          props: {
            listId: selected,
            implicitSelection: search.list === undefined,
            availableIds:
              AsyncResult.isSuccess(result) && !result.waiting
                ? result.value.map(({ id }) => id)
                : null,
          },
        }),
    };
  },
}).make({
  init: () => ({ online: true, disconnected: false, initialListId: null, draft: null }),
  subscriptions: ({ model }) => [
    HtmlSubscription.onConnectivity((online) => Message.ChangedConnectivity({ online })),
    model.online &&
      Subscription.make(
        "list changes",
        Stream.unwrap(HouseholdConnection).pipe(
          Stream.map((event) =>
            event === "disconnected" ? Message.LostConnection() : Message.ReceivedChange(),
          ),
        ),
      ),
  ],
  update: {
    ChangedConnectivity: ($, { online }) =>
      online === $.model.online ? $.model : $.evolve({ online, disconnected: true }),
    LoadedLists: ($, { ids }) =>
      ids[0] && ($.model.initialListId === null || !ids.includes($.model.initialListId))
        ? $.evolve({ initialListId: ids[0] })
        : $.model,
    ReceivedChange: ($) =>
      $.model.online ? $.evolve({ disconnected: false }).run(RefreshLists.make({})) : $.model,
    LostConnection: ($) => $.evolve({ disconnected: true }),
    ClickedRefresh: ($) => $.run(RefreshLists.make({})),
    SelectedList: ($, { listId }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, { list: listId }, { history: "push" }).pipe(
          Command.asNoop,
        ),
      ),
    ClickedNewList: ($) =>
      $.evolve({ draft: { name: "", retryId: null, busy: false, error: null } }).run(
        HtmlCommand.focus(NewListName, () => Component.noop),
      ),
    UpdatedName: ($, { name }) => {
      const { draft } = $.model;

      if (draft === null || draft.busy || draft.retryId !== null) return $.model;

      return $.evolve({ draft: { ...draft, name, error: null } });
    },
    ClickedDiscardDraft: ($) =>
      $.model.draft?.busy
        ? $.model
        : $.evolve({ draft: null }).run(HtmlCommand.focus(NewListButton, () => Component.noop)),
    SubmittedList: ($) => {
      const { draft } = $.model;

      if (draft === null || draft.busy) return $.model;

      if (!isListName(draft.name)) {
        return $.evolve({
          draft: { ...draft, error: invalidListName },
        }).run(HtmlCommand.focus(NewListName, () => Component.noop));
      }

      return $.evolve({ draft: { ...draft, busy: true, error: null } }).run(
        CreateList.make({ name: draft.name, retryId: draft.retryId }),
      );
    },
    CreatedList: ($, { listId }) =>
      $.evolve({ draft: null }).run(
        Router.patchSearch(AppRoute, $.props.route, { list: listId }, { history: "push" }).pipe(
          Command.asNoop,
        ),
        HtmlCommand.focus(NewListButton, () => Component.noop),
      ),
    CreatedListFromTemplate: ($, { listId }) =>
      $.run(
        Router.patchSearch(AppRoute, $.props.route, { list: listId }, { history: "push" }).pipe(
          Command.asNoop,
        ),
      ),
    FailedCreateList: ($, { retryId, reason }) =>
      $.model.draft === null
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, retryId, busy: false, error: reason } }),
  },
  head: () => [Head.title("Lists · fridgedoor")],
  view: (h, { online, disconnected, initialListId, draft }) => {
    const { search } = h.props.route;
    const lists = AsyncResult.getOrElse(h.queries.lists, () => []);
    const selected = search.list ?? initialListId;
    const locked = draft !== null && (draft.busy || draft.retryId !== null);

    const page = h.section
      .class("lists-page")
      .attr("data-prevent-idle", draft === null ? undefined : "");

    const newListButton = Button(h, {
      label: "New list",
      variant: "primary",
      ref: NewListButton,
      onPress: Message.ClickedNewList(),
    });

    const newListForm = () => {
      if (draft === null) return null;

      const invalid = draft.error === invalidListName;

      const failure =
        draft.error !== null && !invalid
          ? Alert(h, { tone: "danger", live: true, message: draft.error })
          : null;

      const name = Field(h, {
        key: "new-list-name",
        label: "List name",
        error: invalid ? invalidListName : undefined,
        control: (field) =>
          Input(h, {
            field,
            ref: NewListName,
            value: draft.name,
            maxLength: 120,
            readOnly: locked,
            onInput: (value) => Message.UpdatedName({ name: value }),
          }),
      });

      const submit = Button(h, {
        label: draft.retryId ? "Retry creation" : "Create list",
        variant: "primary",
        type: "submit",
        pending: draft.busy,
      });

      const discard = Button(h, {
        label: draft.retryId === null ? "Cancel" : "Discard draft",
        describedBy: draft.retryId === null ? undefined : "lists-create-error",
        onPress: Message.ClickedDiscardDraft(),
      });

      const card = Card(h, {
        children: [
          name,
          failure && h.div.id("lists-create-error").children(failure),
          HiddenText(h, {
            element: h.p.attr("role", "status"),
            children: [draft.busy ? "Creating…" : ""],
          }),
          Row(h, { gap: "small", children: [submit, !draft.busy && discard] }),
        ],
      });

      return h.form.on("submit", Message.SubmittedList()).children(card);
    };

    const retryLists = Button(h, { label: "Retry", onPress: Message.ClickedRefresh() });

    const listsFailure = Alert(h, {
      tone: "danger",
      live: true,
      message: "Couldn’t refresh your lists.",
      action: retryLists,
    });

    const templates = ListTemplatesDialog(h, {
      props: { source: lists.find(({ id }) => id === selected) ?? null },
      onEmit: { CreatedList: Message.CreatedListFromTemplate },
    });

    const templatesAction = View.build(h.div, [templates]);

    const header = PageHeader(h, {
      title: "Lists",
      actions: [draft === null ? newListButton : null, templatesAction],
    });

    const [first] = lists;
    const listed = lists.some(({ id }) => id === selected);

    const switcher =
      first === undefined
        ? null
        : Tabs(h, {
            key: "lists",
            label: "Household lists",
            value: selected ?? first.id,
            onSelect: (listId) => Message.SelectedList({ listId }),
            tabs: lists.map(({ id, name }) => ({ value: id, label: name })),
            panel: () => h.children.panel(),
          });

    const content = Stack(h, {
      children: [
        header,
        disconnected || !online
          ? Text(h, {
              tone: "muted",
              element: h.p.attr("role", "status"),
              children: [
                online ? "Reconnecting to the household…" : "Offline. Your drafts are still here.",
              ],
            })
          : null,
        newListForm(),
        AsyncResult.isInitial(h.queries.lists)
          ? Text(h, { element: h.p.attr("role", "status"), children: ["Loading lists…"] })
          : null,
        AsyncResult.isFailure(h.queries.lists) ? listsFailure : null,
        switcher,
        selected === null
          ? Option.exists(AsyncResult.value(h.queries.lists), (value) => value.length === 0)
            ? EmptyLists(h)
            : null
          : listed
            ? null
            : h.children.panel(),
      ],
    });

    return page.children(content);
  },
});

export const ListsPage = ListsPageNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListSharedLists.layer,
      RefreshLists.layer,
      CreateList.layer,
      HouseholdConnection.layer,
    ).pipe(Layer.provide(ListsApi.layer)),
  ),
);
