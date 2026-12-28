import {
  ListId,
  ListName,
  ListTemplate,
  type ListTemplateDetail,
  SharedList,
} from "@fridgedoor/domain/lists";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, type View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { DiscardQuestion } from "#components/discard-question";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Dialog, type DialogPart } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { IconButton } from "#components/ui/icon-button";
import { ellipsis } from "#components/ui/icons/ellipsis";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Menu, type MenuAction } from "#components/ui/menu";
import { Input } from "#components/ui/input";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { Select } from "#components/ui/select";
import { ListSharedLists } from "../queries/lists.ts";
import { GetListTemplate, ListTemplates } from "../queries/list-templates.ts";
import { ListsApi } from "../services/api.ts";

const triggerId = "list-actions-trigger";

export const ListActionsButton = Html.ref("ListActions", "button");

export function listActions<M>(
  h: Html.H<M>,
  options: {
    open: boolean;
    onOpen: M;
    onClose: M;
    templates: M;
    aisles?: ReadonlyArray<MenuAction<M>>;
  },
) {
  return Menu(h, {
    id: "list-actions",
    open: options.open,
    onOpen: options.onOpen,
    onClose: options.onClose,
    align: "end",
    trigger: (part) =>
      IconButton(h, {
        id: triggerId,
        ref: ListActionsButton,
        label: "List actions",
        icon: ellipsis,
        part,
      }),
    items: [
      { key: "templates", label: "Templates", onPress: options.templates },
      ...(options.aisles ?? []),
    ],
  });
}

const Panel = UiSchema.TaggedEnum({
  Closed: {},
  Choosing: {},
  Saving: { source: SharedList, name: Schema.String },
  Confirming: { template: ListTemplate },
});

const Write = UiSchema.TaggedEnum({
  Save: { sourceListId: ListId, name: ListName },
  Copy: { templateId: ListId, name: ListName },
  Remove: { templateId: ListId, version: ListId },
});

const Attempt = Schema.Struct({ write: Write, retryId: Schema.NullOr(ListId) });

const Message = UiSchema.TaggedEnum({
  OpenedTemplates: {},
  RequestedCloseTemplates: {},
  ClickedKeepEditing: {},
  ClickedDiscard: {},
  ClickedSaveAsTemplate: {},
  ClickedDeleteTemplate: {},
  ClickedBack: {},
  ChangedTemplate: { id: Schema.NullOr(ListId) },
  UpdatedListName: { name: Schema.String },
  UpdatedTemplateName: { name: Schema.String },
  SubmittedTemplateForm: {},
  ClickedRefreshTemplates: {},
  ClickedRetryWrite: {},
  ClickedCloseUnconfirmed: {},
  SavedTemplate: { id: ListId, name: ListName },
  CreatedCopy: { listId: ListId },
  RemovedTemplate: {},
  RejectedWrite: { missing: Schema.Boolean },
  UnconfirmedWrite: { attempt: Attempt },
});

const Events = UiSchema.TaggedEnum({ OpenedTemplates: {}, CreatedList: { listId: ListId } });

export { Message as ListTemplatesMessage };

/** The explanation shared by the confirmation buttons. */
const explanationId = "lists-template-explanation";

const TemplateTitle = Html.ref("TemplateTitle", "h2");

const TemplateName = Html.ref("TemplateName", "input");

const CopyName = Html.ref("TemplateCopyName", "input");

const BackButton = Html.ref("TemplateBack", "button");

const RetryButton = Html.ref("TemplateRetry", "button");

const isListName = Schema.is(ListName);

const invalidTemplateName = "Enter a template name of 1–120 characters.";

const invalidCopyName = "Enter a list name of 1–120 characters.";

const deleteDescription =
  "The original list and all lists created from this template will be kept.";

const pendingText = {
  Saving: "Saving template…",
  Choosing: "Creating list…",
  Confirming: "Deleting template…",
  Closed: "",
};

const unconfirmedText = {
  Save: "The template may already have been saved. Retry safely, or close and check your templates before saving again.",
  Copy: "The list may already have been created. Retry safely, or close and check your household lists before creating another copy.",
  Remove:
    "The template may already have been deleted. Retry with the same version, or close and check your templates.",
};

class RefreshTemplates extends Command.Service<RefreshTemplates>()("lists/RefreshTemplates", {
  invalidates: () => [ListTemplates, GetListTemplate],
}) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class WriteTemplate extends Command.Service<WriteTemplate>()("lists/WriteTemplate", {
  args: Attempt.fields,
  success: Message,
  invalidates: ({ write }) =>
    Write.guards.Copy(write) ? [ListSharedLists, ListTemplates] : [ListTemplates],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      ListsApi,
      ({ listTemplates }) =>
        ({ write, retryId }) =>
          Effect.suspend(() => {
            const id = retryId ?? SecureRandom.uuidV4Unsafe();

            const request = Write.match(write, {
              Save: ({ sourceListId, name }) =>
                listTemplates
                  .create({ payload: { id, sourceListId, name } })
                  .pipe(Effect.map(({ id, name }) => Message.SavedTemplate({ id, name }))),
              Copy: ({ templateId, name }) =>
                listTemplates
                  .instantiate({ params: { templateId }, payload: { id, name } })
                  .pipe(Effect.map(({ id: listId }) => Message.CreatedCopy({ listId }))),
              Remove: ({ templateId, version }) =>
                listTemplates
                  .remove({ params: { templateId }, query: { version } })
                  .pipe(Effect.as(Message.RemovedTemplate())),
            });

            return Effect.timeout(request, "8 seconds").pipe(
              Effect.match({
                onSuccess: (message) => message,
                onFailure: (error) => {
                  const missing = Predicate.isTagged("NotFound")(error);
                  const deleting = Write.guards.Remove(write);

                  if (missing && deleting) return Message.RemovedTemplate();

                  if (missing || Predicate.isTagged("Conflict")(error)) {
                    return Message.RejectedWrite({ missing });
                  }

                  return Message.UnconfirmedWrite({
                    attempt: { write, retryId: deleting ? null : id },
                  });
                },
              }),
            );
          }),
    ),
  );
}

const Model = Schema.Struct({
  panel: Panel,
  selectedId: Schema.NullOr(ListId),
  listName: Schema.String,
  busy: Schema.Boolean,
  retry: Schema.NullOr(Attempt),
  error: Schema.NullOr(Schema.String),
  notice: Schema.NullOr(Schema.String),
  /** Whether the dialog is asking about a typed name before it closes. */
  asking: Schema.Boolean,
  /** Closed through that question, with the panel kept so it leaves with its content. */
  discarded: Schema.Boolean,
});

function closedModel(): typeof Model.Type {
  return {
    panel: Panel.Closed(),
    selectedId: null,
    listName: "",
    busy: false,
    retry: null,
    error: null,
    notice: null,
    asking: false,
    discarded: false,
  };
}

function locked({ busy, retry }: typeof Model.Type) {
  return busy || retry !== null;
}

function isOpen({ panel, discarded }: typeof Model.Type) {
  return !discarded && !Panel.guards.Closed(panel);
}

/** Whether closing would lose a name someone typed. A delete has none. */
function hasDraft({ panel, listName }: typeof Model.Type) {
  return Panel.match(panel, {
    Closed: () => false,
    Choosing: () => listName.trim() !== "",
    Saving: ({ name }) => name.trim() !== "",
    Confirming: () => false,
  });
}

function selectedTemplate(
  result: AsyncResult.AsyncResult<readonly ListTemplate[], string>,
  id: string | null,
) {
  return AsyncResult.isSuccess(result)
    ? result.value.find((template) => template.id === id)
    : undefined;
}

function templatePreview(
  h: Html.H<typeof Message.Type>,
  result: AsyncResult.AsyncResult<typeof ListTemplateDetail.Type, string>,
) {
  return AsyncResult.match(result, {
    onInitial: () => h.p("Loading items…"),
    onFailure: () => {
      const retry = IconButton(h, {
        icon: refreshCw,
        label: "Try again to load template items",
        onPress: Message.ClickedRefreshTemplates(),
      });

      return Alert(h, {
        tone: "danger",
        live: true,
        message: "Couldn’t load template items.",
        action: retry,
      });
    },
    onSuccess: ({ value: { items } }) =>
      h.div.children(
        Text(h, {
          children: [items.length === 1 ? "1 saved item" : `${items.length} saved items`],
        }),
        items.length > 0 &&
          h.ul
            .class("lists-template-preview")
            .attr("aria-label", "Saved items")
            .children(
              items.map((text) => h.li.attr("dir", "auto").children(Text(h, { children: [text] }))),
            ),
      ),
  });
}

function chooseTemplate(
  h: Html.H<typeof Message.Type>,
  { selectedId, listName, error }: typeof Model.Type,
  result: AsyncResult.AsyncResult<readonly ListTemplate[], string>,
  detail: AsyncResult.AsyncResult<typeof ListTemplateDetail.Type, string>,
  saveable: boolean,
) {
  const templates = AsyncResult.getOrElse(result, () => []).toSorted((a, b) =>
    a.name.localeCompare(b.name),
  );

  const selected = selectedTemplate(result, selectedId);

  const retryTemplates = IconButton(h, {
    icon: refreshCw,
    label: "Try again to load templates",
    onPress: Message.ClickedRefreshTemplates(),
  });

  const loadFailure =
    AsyncResult.isFailure(result) &&
    Alert(h, {
      tone: "danger",
      live: true,
      message: "Couldn’t load templates.",
      action: retryTemplates,
    });

  const options = [
    { value: "", label: "Choose a template" },
    ...(selectedId !== null && selected === undefined
      ? [{ value: selectedId, label: "Selected template unavailable" }]
      : []),
    ...templates.map(({ id, name }) => ({ value: id, label: name })),
  ];

  const template =
    (templates.length > 0 || selectedId !== null) &&
    Field(h, {
      key: "template",
      label: "Template",
      kind: "popup",
      disabled: templates.length === 0,
      control: (field) =>
        Select(h, {
          field,
          value: selectedId ?? "",
          options,
          onSelect: (id) => Message.ChangedTemplate({ id: id || null }),
        }),
    });

  const copyName =
    (templates.length > 0 || listName !== "") &&
    Field(h, {
      key: "copy-name",
      label: "New list name",
      error: error === invalidCopyName ? error : undefined,
      control: (field) =>
        Input(h, {
          field,
          ref: CopyName,
          value: listName,
          maxLength: 120,
          onInput: (name) => Message.UpdatedListName({ name }),
        }),
    });

  const create = Button(h, {
    key: "create",
    label: "Create list from template",
    variant: "primary",
    type: "submit",
    disabled: selected === undefined,
  });

  const remove = Button(h, {
    key: "delete",
    label: "Delete template",
    disabled: selected === undefined,
    onPress: Message.ClickedDeleteTemplate(),
  });

  return [
    AsyncResult.isInitial(result) &&
      Text(h, { element: h.p.attr("role", "status"), children: ["Loading templates…"] }),
    loadFailure,
    AsyncResult.isSuccess(result) &&
      templates.length === 0 &&
      Text(h, { children: ["No saved templates yet."] }),
    template,
    selected !== undefined && templatePreview(h, detail),
    copyName,
    (templates.length > 0 || saveable) &&
      Row(h, {
        gap: "small",
        children: [
          templates.length > 0 && create,
          templates.length > 0 && remove,
          saveable &&
            Button(h, {
              key: "save-as",
              label: "Save as template",
              onPress: Message.ClickedSaveAsTemplate(),
            }),
        ],
      }),
  ];
}

function unconfirmedWrite(h: Html.H<typeof Message.Type>, { write }: typeof Attempt.Type) {
  const failure = Alert(h, { tone: "danger", live: true, message: unconfirmedText[write._tag] });

  return h.div.id("lists-template-unconfirmed").children(failure);
}

export const ListTemplatesDialogNoDeps = Html.component({
  name: "ListTemplatesDialog",
  props: Schema.Struct({
    source: Schema.NullOr(SharedList),
    requested: Schema.optionalKey(Schema.Boolean),
  }),
  model: Model,
  message: Message,
  events: Events,
  restore: false,
  queries: {
    detail: {
      query: GetListTemplate,
      dropPrevious: true,
      args: ({ model: { panel, selectedId } }) =>
        selectedId !== null && (Panel.guards.Choosing(panel) || Panel.guards.Confirming(panel))
          ? { templateId: selectedId }
          : undefined,
    },
    templates: {
      query: ListTemplates,
      args: ({ model }) => (Panel.guards.Closed(model.panel) ? undefined : {}),
    },
  },
}).make({
  init: closedModel,
  subscriptions: ({ props }) => [
    props.requested === true &&
      Subscription.make("open templates", Stream.succeed(Message.OpenedTemplates())),
  ],
  update: {
    OpenedTemplates: ($) =>
      $.set(isOpen($.model) ? $.model : { ...closedModel(), panel: Panel.Choosing() }).emit(
        Events.OpenedTemplates(),
      ),
    RequestedCloseTemplates: ($) => {
      if ($.model.busy || $.model.discarded) return $.model;

      if (hasDraft($.model)) return $.evolve({ asking: true });

      return locked($.model) ? $.model : $.set(closedModel());
    },
    ClickedKeepEditing: ($) => {
      const { panel, retry } = $.model;

      const back =
        retry !== null
          ? HtmlCommand.focus(RetryButton, () => Component.noop)
          : HtmlCommand.focus(
              Panel.guards.Saving(panel) ? TemplateName : CopyName,
              () => Component.noop,
            );

      return $.evolve({ asking: false }).run(back);
    },
    ClickedDiscard: ($) =>
      $.model.asking ? $.evolve({ asking: false, discarded: true }) : $.model,
    ClickedSaveAsTemplate: ($) => {
      const { source } = $.props;

      return !locked($.model) && Panel.guards.Choosing($.model.panel) && source !== null
        ? $.evolve({ panel: Panel.Saving({ source, name: "" }), error: null, notice: null }).run(
            HtmlCommand.focus(TemplateName, () => Component.noop),
          )
        : $.model;
    },
    ClickedDeleteTemplate: ($) => {
      const template = selectedTemplate($.queries.templates, $.model.selectedId);

      return !locked($.model) && Panel.guards.Choosing($.model.panel) && template !== undefined
        ? $.evolve({ panel: Panel.Confirming({ template }), error: null, notice: null }).run(
            HtmlCommand.focus(BackButton, () => Component.noop),
          )
        : $.model;
    },
    ClickedBack: ($) =>
      locked($.model)
        ? $.model
        : $.evolve({ panel: Panel.Choosing(), error: null, notice: null }).run(
            HtmlCommand.focus(TemplateTitle, () => Component.noop),
          ),
    ChangedTemplate: ($, { id }) =>
      locked($.model) ? $.model : $.evolve({ selectedId: id, error: null, notice: null }),
    UpdatedListName: ($, { name }) =>
      locked($.model) ? $.model : $.evolve({ listName: name, error: null, notice: null }),
    UpdatedTemplateName: ($, { name }) => {
      const { panel } = $.model;

      return !locked($.model) && Panel.guards.Saving(panel)
        ? $.evolve({ panel: Panel.Saving({ source: panel.source, name }), error: null })
        : $.model;
    },
    SubmittedTemplateForm: ($) => {
      const { panel, selectedId, listName } = $.model;

      if (locked($.model) || Panel.guards.Closed(panel)) return $.model;

      if (Panel.guards.Confirming(panel)) {
        const detail = $.queries.detail;

        if (!AsyncResult.isSuccess(detail) || detail.value.id !== panel.template.id) return $.model;

        const { id, version } = panel.template;

        return $.evolve({ busy: true, error: null }).run(
          WriteTemplate.make({ write: Write.Remove({ templateId: id, version }), retryId: null }),
        );
      }

      const saving = Panel.guards.Saving(panel);
      const name = saving ? panel.name : listName;

      if (!isListName(name)) {
        return $.evolve({
          error: saving ? invalidTemplateName : invalidCopyName,
        }).run(HtmlCommand.focus(saving ? TemplateName : CopyName, () => Component.noop));
      }

      const template = selectedTemplate($.queries.templates, selectedId);

      const write = saving
        ? Write.Save({ sourceListId: panel.source.id, name })
        : template && Write.Copy({ templateId: template.id, name });

      if (write === undefined) return $.evolve({ error: "Choose a template first." });

      return $.evolve({ busy: true, error: null, notice: null }).run(
        WriteTemplate.make({ write, retryId: null }),
      );
    },
    ClickedRefreshTemplates: ($) => $.run(RefreshTemplates.make({})),
    ClickedRetryWrite: ($) =>
      $.model.busy || $.model.retry === null
        ? $.model
        : $.evolve({ busy: true, retry: null }).run(WriteTemplate.make($.model.retry)),
    ClickedCloseUnconfirmed: ($) => ($.model.retry === null ? $.model : $.set(closedModel())),
    SavedTemplate: ($, { id, name }) =>
      $.evolve({
        busy: false,
        panel: Panel.Choosing(),
        selectedId: id,
        notice: `Saved “${name}”.`,
      }).run(HtmlCommand.focus(TemplateTitle, () => Component.noop)),
    CreatedCopy: ($, { listId }) => $.set(closedModel()).emit(Events.CreatedList({ listId })),
    RemovedTemplate: ($) =>
      $.evolve({
        busy: false,
        panel: Panel.Choosing(),
        selectedId: null,
        notice: "Template removed.",
      }).run(HtmlCommand.focus(TemplateTitle, () => Component.noop)),
    RejectedWrite: ($, { missing }) => {
      const { panel } = $.model;

      if (Panel.guards.Confirming(panel)) {
        return $.evolve({
          busy: false,
          panel: Panel.Choosing(),
          error: "The template changed. Review it again before deleting.",
        }).run(HtmlCommand.focus(TemplateTitle, () => Component.noop));
      }

      const error = Panel.guards.Saving(panel)
        ? missing
          ? "The source list is no longer available. Your template name is still here."
          : "This template could not be saved. Your template name is still here."
        : missing
          ? "This template is no longer available. Choose another template to use your list name."
          : "This copy could not be created. Your list name is still here.";

      return $.evolve({ busy: false, error }).run(
        HtmlCommand.focus(
          Panel.guards.Saving(panel) ? TemplateName : CopyName,
          () => Component.noop,
        ),
      );
    },
    UnconfirmedWrite: ($, { attempt }) =>
      $.evolve({ busy: false, retry: attempt }).run(
        HtmlCommand.focus(RetryButton, () => Component.noop),
      ),
  },
  view: (h, model) => {
    const { panel, busy, retry, error, notice } = model;
    const { source } = h.props;
    const open = isOpen(model);

    const title = Panel.match(panel, {
      Closed: () => "List templates",
      Choosing: () => "List templates",
      Saving: () => "Save as template",
      Confirming: () => "Delete template?",
    });

    const failure =
      error !== null && error !== invalidTemplateName && error !== invalidCopyName
        ? Alert(h, { tone: "danger", live: true, message: error })
        : null;

    const explanation = (text: string) =>
      Text(h, { element: h.p.id(explanationId), children: [text] });

    const body = () => {
      if (busy) {
        return Text(h, {
          element: h.p.attr("role", "status"),
          children: [pendingText[panel._tag]],
        });
      }

      if (retry !== null) return unconfirmedWrite(h, retry);

      return Panel.match(panel, {
        Closed: () => null,
        Choosing: () => {
          return Stack(h, {
            children: chooseTemplate(
              h,
              model,
              h.queries.templates,
              h.queries.detail,
              source !== null,
            ),
          });
        },
        Saving: ({ source, name }) => {
          const field = Field(h, {
            key: "template-name",
            label: "Template name",
            error: error === invalidTemplateName ? error : undefined,
            control: (field) =>
              Input(h, {
                field,
                ref: TemplateName,
                value: name,
                maxLength: 120,
                onInput: (name) => Message.UpdatedTemplateName({ name }),
              }),
          });

          return Stack(h, {
            children: [
              explanation(`Save the items already on “${source.name}”, including checked items.`),
              field,
            ],
          });
        },
        Confirming: ({ template }) =>
          Stack(h, {
            children: [
              explanation(`Delete “${template.name}”? ${deleteDescription}`),
              templatePreview(h, h.queries.detail),
            ],
          }),
      });
    };

    const content = Stack(h, {
      children: [
        failure,
        notice && Text(h, { element: h.p.attr("role", "status"), children: [notice] }),
        body(),
      ],
    });

    const actions = (close: DialogPart<typeof Message.Type>) => {
      if (busy) return [];

      if (retry !== null) {
        const again = Button(h, {
          label: "Retry",
          variant: "primary",
          ref: RetryButton,
          onPress: Message.ClickedRetryWrite(),
        });

        const abandon = Button(h, {
          label: "Close without confirming",
          describedBy: "lists-template-unconfirmed",
          onPress: Message.ClickedCloseUnconfirmed(),
        });

        return [abandon, again];
      }

      return Panel.match(panel, {
        Closed: (): ReadonlyArray<View.Element<typeof Message.Type>> => [],
        Choosing: () => [Button(h, { label: "Close", key: "close", part: close })],
        Saving: () => {
          const save = Button(h, {
            label: "Save template",
            key: "save",
            variant: "primary",
            type: "submit",
            describedBy: explanationId,
          });

          const back = Button(h, {
            label: "Back",
            key: "back",
            onPress: Message.ClickedBack(),
          });

          return [back, save];
        },
        Confirming: () => {
          const cancel = Button(h, {
            label: "Cancel",
            key: "cancel",
            ref: BackButton,
            describedBy: explanationId,
            onPress: Message.ClickedBack(),
          });

          const confirm = Button(h, {
            label: "Confirm delete",
            key: "confirm",
            variant: "danger",
            type: "submit",
            disabled: !AsyncResult.isSuccess(h.queries.detail),
          });

          return [cancel, confirm];
        },
      });
    };

    const dialog = Dialog(h, {
      open,
      title,
      titleRef: TemplateTitle,
      keepOpenOnOutsidePress: true,
      triggerId,
      onClose: Message.RequestedCloseTemplates(),
      onSubmit: Message.SubmittedTemplateForm(),
      children: [
        content,
        DiscardQuestion(h, {
          open: model.asking,
          unconfirmed: retry !== null,
          onKeep: Message.ClickedKeepEditing(),
          onDiscard: Message.ClickedDiscard(),
        }),
      ],
      actions,
    });

    return h.div.attr("data-prevent-idle", open ? "" : undefined).children(dialog);
  },
});

export const ListTemplatesDialog = ListTemplatesDialogNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetListTemplate.layer,
      ListTemplates.layer,
      WriteTemplate.layer,
      RefreshTemplates.layer,
    ).pipe(Layer.provide(ListsApi.layer)),
  ),
);
