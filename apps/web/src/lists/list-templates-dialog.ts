import {
  ListId,
  ListName,
  ListTemplate,
  type ListTemplateDetail,
  SharedList,
} from "@fridgedoor/domain/lists";
import { Effect, Layer, Predicate, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { ListSharedLists } from "../queries/lists.ts";
import { GetListTemplate, ListTemplates } from "../queries/list-templates.ts";
import { ListsApi } from "../services/api.ts";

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

const Events = UiSchema.TaggedEnum({ CreatedList: { listId: ListId } });

const TemplateHeading = Html.ref("TemplateHeading", "h2");

const TemplateName = Html.ref("TemplateName", "input");

const CopyName = Html.ref("TemplateCopyName", "input");

const BackButton = Html.ref("TemplateBack", "button");

const RetryButton = Html.ref("TemplateRetry", "button");

const isListName = Schema.is(ListName);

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
  };
}

function locked({ busy, retry }: typeof Model.Type) {
  return busy || retry !== null;
}

function selectedTemplate(
  result: AsyncResult.AsyncResult<readonly ListTemplate[], string>,
  id: string | null,
) {
  return AsyncResult.isSuccess(result)
    ? result.value.find((template) => template.id === id)
    : undefined;
}

function button(h: Html.H<typeof Message.Type>, label: string, message: typeof Message.Type) {
  return h.button.class("lists-button").attr("type", "button").on("click", message).children(label);
}

function templatePreview(
  h: Html.H<typeof Message.Type>,
  result: AsyncResult.AsyncResult<typeof ListTemplateDetail.Type, string>,
) {
  return AsyncResult.match(result, {
    onInitial: () => h.p("Loading items…"),
    onFailure: () =>
      h.div.children(
        h.p.attr("role", "alert").children("Couldn’t load template items."),
        button(h, "Retry items", Message.ClickedRefreshTemplates()),
      ),
    onSuccess: ({ value: { items } }) =>
      h.div.children(
        h.p(items.length === 1 ? "1 saved item" : `${items.length} saved items`),
        items.length > 0 &&
          h.ul
            .class("lists-template-preview")
            .attr("aria-label", "Saved items")
            .children(items.map((text) => h.li.attr("dir", "auto").children(text))),
      ),
  });
}

function chooseTemplate(
  h: Html.H<typeof Message.Type>,
  { selectedId, listName }: typeof Model.Type,
  result: AsyncResult.AsyncResult<readonly ListTemplate[], string>,
  detail: AsyncResult.AsyncResult<typeof ListTemplateDetail.Type, string>,
) {
  const templates = AsyncResult.getOrElse(result, () => []).toSorted((a, b) =>
    a.name.localeCompare(b.name),
  );

  const selected = selectedTemplate(result, selectedId);

  return h.div(
    AsyncResult.isInitial(result) && h.p.attr("role", "status").children("Loading templates…"),
    AsyncResult.isFailure(result) &&
      h.div
        .class("lists-notice")
        .children(
          h.p.attr("role", "alert").children("Couldn’t load templates."),
          button(h, "Retry templates", Message.ClickedRefreshTemplates()),
        ),
    AsyncResult.isSuccess(result) && templates.length === 0 && h.p("No saved templates yet."),
    (templates.length > 0 || selectedId !== null || listName !== "") &&
      h.form
        .class("lists-form")
        .on("submit", Message.SubmittedTemplateForm())
        .children(
          (templates.length > 0 || selectedId !== null) &&
            h.label.children(
              "Template",
              h.select
                .disabled(templates.length === 0)
                .value(selectedId ?? "")
                .on("change", ({ value }) => Message.ChangedTemplate({ id: value || null }))
                .children(
                  h.option.attr("value", "").children("Choose a template"),
                  selectedId !== null &&
                    selected === undefined &&
                    h.option.attr("value", selectedId).children("Selected template unavailable"),
                  templates.map(({ id, name }) =>
                    h.option.key(id).attr("value", id).children(name),
                  ),
                ),
            ),
          selected !== undefined && templatePreview(h, detail),
          (templates.length > 0 || listName !== "") &&
            h.label.children(
              "New list name",
              h.input
                .ref(CopyName)
                .attr("maxlength", "120")
                .value(listName)
                .on("input", ({ value }) => Message.UpdatedListName({ name: value })),
            ),
          templates.length > 0 &&
            h.div.class("lists-actions").children(
              h.button
                .class("lists-button lists-primary")
                .attr("type", "submit")
                .disabled(selected === undefined)
                .children("Create list from template"),
              button(h, "Delete template", Message.ClickedDeleteTemplate()).disabled(
                selected === undefined,
              ),
            ),
        ),
  );
}

function retryWrite(h: Html.H<typeof Message.Type>, { write }: typeof Attempt.Type) {
  return h.div(
    h.p
      .attrs({ role: "alert", id: "lists-template-unconfirmed" })
      .children(unconfirmedText[write._tag]),
    h.div
      .class("lists-actions")
      .children(
        button(h, "Retry", Message.ClickedRetryWrite()).ref(RetryButton).class("lists-primary"),
        button(h, "Close without confirming", Message.ClickedCloseUnconfirmed()).attr(
          "aria-describedby",
          "lists-template-unconfirmed",
        ),
      ),
  );
}

export const ListTemplatesDialogNoDeps = Html.component({
  name: "ListTemplatesDialog",
  props: Schema.Struct({ source: Schema.NullOr(SharedList) }),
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
  update: {
    OpenedTemplates: ($) =>
      Panel.guards.Closed($.model.panel) ? $.evolve({ panel: Panel.Choosing() }) : $.model,
    RequestedCloseTemplates: ($) => (locked($.model) ? $.model : $.set(closedModel())),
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
            HtmlCommand.focus(TemplateHeading, () => Component.noop),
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
          error: saving
            ? "Enter a template name of 1–120 characters."
            : "Enter a list name of 1–120 characters.",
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
      }).run(HtmlCommand.focus(TemplateHeading, () => Component.noop)),
    CreatedCopy: ($, { listId }) => $.set(closedModel()).emit(Events.CreatedList({ listId })),
    RemovedTemplate: ($) =>
      $.evolve({
        busy: false,
        panel: Panel.Choosing(),
        selectedId: null,
        notice: "Template removed.",
      }).run(HtmlCommand.focus(TemplateHeading, () => Component.noop)),
    RejectedWrite: ($, { missing }) => {
      const { panel } = $.model;

      if (Panel.guards.Confirming(panel)) {
        return $.evolve({
          busy: false,
          panel: Panel.Choosing(),
          error: "The template changed. Review it again before deleting.",
        }).run(HtmlCommand.focus(TemplateHeading, () => Component.noop));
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
    const open = !Panel.guards.Closed(panel);

    return Dialog(h, {
      props: { open, disablePointerDismissal: true },
      onEmit: {
        RequestedOpen: () => Message.OpenedTemplates(),
        RequestedClose: () => Message.RequestedCloseTemplates(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div.attr("data-prevent-idle", open ? "" : undefined).children(
          dialog.trigger(h.button.class("lists-button")).children("Templates"),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("editor-backdrop")),
            dialog.viewport(h.div.class("editor-viewport lists-template-viewport")).children(
              dialog.popup(h.div.class("editor-panel lists-template-dialog")).children(
                dialog
                  .title(h.h2)
                  .ref(TemplateHeading)
                  .attr("tabindex", "-1")
                  .children(
                    Panel.match(panel, {
                      Closed: () => "List templates",
                      Choosing: () => "List templates",
                      Saving: () => "Save as template",
                      Confirming: () => "Delete template?",
                    }),
                  ),
                error && h.p.class("lists-error").attr("role", "alert").children(error),
                notice && h.p.attr("role", "status").children(notice),
                busy
                  ? h.p.attr("role", "status").children(pendingText[panel._tag])
                  : retry !== null
                    ? retryWrite(h, retry)
                    : Panel.match(panel, {
                        Closed: () => null,
                        Choosing: () =>
                          h.div
                            .class("lists-template-content")
                            .children(
                              chooseTemplate(h, model, h.queries.templates, h.queries.detail),
                              h.div
                                .class("lists-actions")
                                .children(
                                  source !== null &&
                                    button(h, "Save as template", Message.ClickedSaveAsTemplate()),
                                  dialog
                                    .close(h.button.class("lists-button").attr("type", "button"))
                                    .children("Close"),
                                ),
                            ),
                        Saving: ({ source, name }) =>
                          h.form
                            .class("lists-form")
                            .on("submit", Message.SubmittedTemplateForm())
                            .children(
                              dialog
                                .description(h.p)
                                .children(
                                  `Save the items already on “${source.name}”, including checked items.`,
                                ),
                              h.label.children(
                                "Template name",
                                h.input
                                  .ref(TemplateName)
                                  .attr("maxlength", "120")
                                  .value(name)
                                  .on("input", ({ value }) =>
                                    Message.UpdatedTemplateName({ name: value }),
                                  ),
                              ),
                              h.div
                                .class("lists-actions")
                                .children(
                                  h.button
                                    .class("lists-button lists-primary")
                                    .attr("type", "submit")
                                    .children("Save template"),
                                  button(h, "Back", Message.ClickedBack()),
                                ),
                            ),
                        Confirming: ({ template }) =>
                          h.form
                            .class("lists-form")
                            .on("submit", Message.SubmittedTemplateForm())
                            .children(
                              dialog
                                .description(h.p)
                                .children(`Delete “${template.name}”? ${deleteDescription}`),
                              templatePreview(h, h.queries.detail),
                              h.div
                                .class("lists-actions")
                                .children(
                                  button(h, "Cancel", Message.ClickedBack()).ref(BackButton),
                                  h.button
                                    .class("lists-button lists-template-delete")
                                    .disabled(!AsyncResult.isSuccess(h.queries.detail))
                                    .attr("type", "submit")
                                    .children("Confirm delete"),
                                ),
                            ),
                      }),
              ),
            ),
          ),
        ),
    });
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
