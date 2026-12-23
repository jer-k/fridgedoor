import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#queries/retry-failed-read";
import { SectionHeader } from "#components/section-header";
import { ListCountdowns } from "#queries/countdowns";
import {
  Countdown,
  CountdownId,
  CountdownWrite,
  NewCountdown,
} from "@fridgedoor/domain/countdowns";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { SecureRandom } from "effect/crypto";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { AlertDialog, Dialog, DialogTrigger } from "effect/ui/kit";
import { calendarDateLabel } from "#domain/day-range";
import { CountdownsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";
import "./countdown-settings.css";

const fields = { name: Schema.String, date: Schema.String };

const Draft = UiSchema.TaggedEnum({
  Create: { id: CountdownId, ...fields, triggerId: Schema.String },
  Edit: { original: Countdown, ...fields, triggerId: Schema.String },
  Delete: { original: Countdown, triggerId: Schema.String },
});

const Write = UiSchema.TaggedEnum({
  Create: { payload: NewCountdown },
  Edit: { countdownId: CountdownId, payload: CountdownWrite },
  Delete: { countdownId: CountdownId, version: Countdown.fields.version },
});

const WriteIssue = Schema.Literals(["conflict", "missing", "unconfirmed"]);

const Status = Schema.NullOr(Schema.Literals(["saving", "invalid", ...WriteIssue.literals]));

const Message = UiSchema.TaggedEnum({
  ChangedVisibility: { visible: Schema.Boolean },
  ReceivedHouseholdChange: {},
  ClickedReload: {},
  OpenedCreate: { id: CountdownId, triggerId: Schema.String },
  OpenedRow: {
    id: CountdownId,
    mode: Schema.Literals(["Edit", "Delete"]),
    triggerId: Schema.String,
  },
  ChangedField: { field: Schema.Literals(["name", "date"]), value: Schema.String },
  ClosedEditor: {},
  SubmittedCountdown: {},
  RetriedWrite: {},
  ReviewedVersion: { version: Countdown.fields.version },
  SavedCountdown: {},
  FailedWrite: { issue: WriteIssue },
});

type Message = typeof Message.Type;

class RefreshCountdowns extends Command.Service<RefreshCountdowns>()(
  "countdowns/RefreshCountdowns",
  {
    args: {},
    invalidates: () => [ListCountdowns],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

class WriteCountdown extends Command.Service<WriteCountdown>()("countdowns/WriteCountdown", {
  args: { write: Write },
  success: Schema.Void,
  error: WriteIssue,
  invalidates: () => [ListCountdowns],
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CountdownsApi,
      (api) =>
        ({ write }) =>
          Write.match(write, {
            Create: ({ payload }) => api.countdowns.create({ payload }).pipe(Effect.asVoid),
            Edit: ({ countdownId, payload }) =>
              api.countdowns.update({ params: { countdownId }, payload }).pipe(Effect.asVoid),
            Delete: ({ countdownId, version }) =>
              api.countdowns.remove({ params: { countdownId }, query: { version } }),
          }).pipe(
            Effect.timeout("8 seconds"),
            Effect.mapError((error) =>
              Predicate.isTagged(error, "Conflict")
                ? "conflict"
                : Predicate.isTagged(error, "NotFound")
                  ? "missing"
                  : "unconfirmed",
            ),
          ),
    ),
  );
}

const validNewCountdown = Schema.is(NewCountdown);

function writeRequest(draft: typeof Draft.Type) {
  if (Draft.guards.Delete(draft))
    return Write.Delete({ countdownId: draft.original.id, version: draft.original.version });

  const { name, date } = draft;
  const value = { id: Draft.guards.Create(draft) ? draft.id : draft.original.id, name, date };

  if (!validNewCountdown(value)) return null;

  return Draft.guards.Create(draft)
    ? Write.Create({ payload: value })
    : Write.Edit({
        countdownId: value.id,
        payload: { name, date, version: draft.original.version },
      });
}

function settledRow(
  result: AsyncResult.AsyncResult<ReadonlyArray<Countdown>, unknown>,
  id: string,
) {
  return AsyncResult.isSuccess(result) && !result.waiting
    ? (result.value.find((row) => row.id === id) ?? null)
    : undefined;
}

function CountdownDetails(h: Html.H<Message>, row: Countdown, locale: string) {
  return h.div
    .class("countdown-details")
    .children(
      h.strong.attr("dir", "auto").children(row.name),
      h.time.attr("datetime", row.date).children(calendarDateLabel(row.date, locale)),
    );
}

function ConflictReview(
  h: Html.H<Message>,
  draft: typeof Draft.Type,
  result: AsyncResult.AsyncResult<ReadonlyArray<Countdown>, unknown>,
  locale: string,
) {
  if (Draft.guards.Create(draft))
    return h.p
      .class("editor-error")
      .attr("role", "alert")
      .children(
        "This countdown may already have been saved. Close this form and check the list before adding it again.",
      );

  const current = settledRow(result, draft.original.id);

  return h.div
    .key("conflict")
    .class("countdown-conflict")
    .children(
      h.p
        .class("editor-error")
        .attr("role", "alert")
        .children(
          Draft.guards.Delete(draft)
            ? "This countdown changed on another device. Review it before deleting."
            : "This countdown changed on another device. Your draft is still here.",
        ),
      current === null
        ? h.p("This countdown is no longer available.")
        : current !== undefined && current.version !== draft.original.version
          ? [
              h.p("Current version"),
              CountdownDetails(h, current, locale),
              h.button
                .class("editor-button")
                .attr("type", "button")
                .on("click", Message.ReviewedVersion({ version: current.version }), {
                  preventDefault: true,
                })
                .children(
                  Draft.guards.Delete(draft) ? "Review this countdown" : "Keep editing my draft",
                ),
            ]
          : readWaiting(result)
            ? h.p.attr("role", "status").children("Loading the current version…")
            : h.button
                .class("editor-button")
                .attr("type", "button")
                .on("click", Message.ClickedReload(), { preventDefault: true })
                .children("Reload current version"),
    );
}

const countdownEditorId = (h: Html.H<Message>) => h.id("countdown-editor");

function CountdownEditor(
  h: Html.H<Message>,
  draft: typeof Draft.Type | null,
  status: typeof Status.Type,
  result: AsyncResult.AsyncResult<ReadonlyArray<Countdown>, unknown>,
  locale: string,
) {
  const removing = Draft.guards.Delete(draft);
  const Popup = removing ? AlertDialog : Dialog;
  const busy = status === "saving";
  const retrying = status === "unconfirmed";
  const canSubmit = status === null || status === "invalid";
  const usesYearZero = Draft.guards.Edit(draft) && draft.original.date.startsWith("0000-");
  const action = removing ? "Delete countdown" : "Save countdown";

  const title = removing
    ? "Delete countdown?"
    : Draft.guards.Edit(draft)
      ? "Edit countdown"
      : "New countdown";

  return Popup(h, {
    props: {
      id: countdownEditorId(h),
      open: draft !== null,
      triggerId: removing && busy ? h.id("add-countdown") : draft?.triggerId,
      disablePointerDismissal: true,
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => Message.ClosedEditor(),
      Settled: () => undefined,
    },
    view: (dialog) =>
      draft === null
        ? View.text("")
        : (dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("editor-backdrop")),
            dialog.viewport(h.div.class("editor-viewport")).children(
              dialog.popup(h.div.class("editor-panel")).children(
                dialog.title(h.h2).children(title),
                removing &&
                  dialog
                    .description(h.p.class("countdown-delete-description"))
                    .children(
                      "Permanently delete ",
                      h.strong.attr("dir", "auto").children(draft.original.name),
                      " on ",
                      h.time
                        .attr("datetime", draft.original.date)
                        .children(calendarDateLabel(draft.original.date, locale)),
                      "?",
                    ),
                h.form.on("submit", Message.SubmittedCountdown()).children(
                  !removing &&
                    h.fieldset.disabled(busy || retrying || status === "missing").children(
                      h.label.class("editor-field").children(
                        "Name",
                        h.input
                          .attr("maxlength", "120")
                          .value(draft.name)
                          .on("input", ({ value }) =>
                            Message.ChangedField({ field: "name", value }),
                          ),
                      ),
                      h.label.class("editor-field").children(
                        "Date",
                        h.input
                          .attrs(
                            usesYearZero
                              ? { placeholder: "YYYY-MM-DD" }
                              : { type: "date", min: "0001-01-01", max: "9999-12-31" },
                          )
                          .value(draft.date)
                          .on("input", ({ value }) =>
                            Message.ChangedField({ field: "date", value }),
                          ),
                      ),
                    ),
                  status === "invalid" &&
                    h.p
                      .class("editor-error")
                      .attr("role", "alert")
                      .children(
                        "Enter a single-line name of up to 120 characters and a valid date.",
                      ),
                  status === "missing" &&
                    h.p
                      .class("editor-error")
                      .attr("role", "alert")
                      .children("This countdown is no longer available."),
                  busy && h.p.attr("role", "status").children(removing ? "Deleting…" : "Saving…"),
                  retrying &&
                    h.p
                      .class("editor-error")
                      .attr("role", "alert")
                      .children(
                        "The server didn’t confirm the change. Retry to send the same request.",
                      ),
                  status === "conflict" && ConflictReview(h, draft, result, locale),
                  h.div
                    .key("actions")
                    .class("editor-actions")
                    .children(
                      dialog
                        .initialFocus(
                          dialog.close(
                            h.button.class("editor-button").attr("type", "button").disabled(busy),
                          ),
                        )
                        .children(retrying ? "Close" : "Cancel"),
                      retrying
                        ? h.button
                            .class(
                              removing
                                ? "editor-button editor-danger"
                                : "editor-button editor-primary",
                            )
                            .attr("type", "button")
                            .on("click", Message.RetriedWrite(), { preventDefault: true })
                            .children(removing ? "Retry delete" : "Retry save")
                        : h.button
                            .class(
                              removing
                                ? "editor-button editor-danger"
                                : "editor-button editor-primary",
                            )
                            .attr("type", "submit")
                            .disabled(!canSubmit)
                            .children(action),
                    ),
                ),
              ),
            ),
          ) ?? View.text("")),
  });
}

const runWrite = (write: typeof Write.Type) =>
  WriteCountdown.make({ write }).pipe(
    Command.match({
      onSuccess: () => Message.SavedCountdown(),
      onFailure: (issue) => Message.FailedWrite({ issue }),
    }),
    Command.afterRefetch("8 seconds"),
  );

export const CountdownSettingsNoDeps = Html.component({
  name: "CountdownSettings",
  props: Schema.Struct({ locale: Schema.String }),
  model: Schema.Struct({
    visible: Schema.Boolean,
    draft: Schema.NullOr(Draft),
    status: Status,
  }),
  message: Message,
  queries: { countdowns: { query: ListCountdowns, args: () => ({}) } },
  restore: false,
}).make({
  init: () => ({ visible: false, draft: null, status: null }),
  subscriptions: ({ model }) => [
    HtmlSubscription.onVisibility((visible) => Message.ChangedVisibility({ visible })),
    model.visible &&
      Subscription.make(
        "household-countdowns",
        Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.ReceivedHouseholdChange())),
      ),
  ],
  update: {
    ChangedVisibility: ($, { visible }) => $.evolve({ visible }),
    ReceivedHouseholdChange: ($) => $.run(RefreshCountdowns.make({})),
    ClickedReload: ($) => $.run(RefreshCountdowns.make({})),
    OpenedCreate: ($, { id, triggerId }) =>
      $.model.draft === null
        ? $.evolve({ draft: Draft.Create({ id, triggerId, name: "", date: "" }), status: null })
        : $.model,
    OpenedRow: ($, { mode, id, triggerId }) => {
      if ($.model.draft !== null) return $.model;

      const row = AsyncResult.getOrElse($.queries.countdowns, () => []).find(
        (item) => item.id === id,
      );

      if (row === undefined) return $.model;

      return $.evolve({
        draft:
          mode === "Delete"
            ? Draft.Delete({ original: row, triggerId })
            : Draft.Edit({ original: row, triggerId, name: row.name, date: row.date }),
        status: null,
      });
    },
    ChangedField: ($, { field, value }) => {
      const { draft, status } = $.model;

      return draft === null ||
        Draft.guards.Delete(draft) ||
        status === "saving" ||
        status === "unconfirmed" ||
        status === "missing"
        ? $.model
        : $.evolve({
            draft: { ...draft, [field]: value },
            status: status === "invalid" ? null : status,
          });
    },
    ClosedEditor: ($) =>
      $.model.status === "saving" ? $.model : $.evolve({ draft: null, status: null }),
    SubmittedCountdown: ($) => {
      const { draft, status } = $.model;

      if (draft === null || (status !== null && status !== "invalid")) return $.model;

      const write = writeRequest(draft);

      return write === null
        ? $.evolve({ status: "invalid" })
        : $.evolve({ status: "saving" }).run(runWrite(write));
    },
    RetriedWrite: ($) => {
      const { draft, status } = $.model;

      if (draft === null || status !== "unconfirmed") return $.model;

      const write = writeRequest(draft);

      return write === null ? $.model : $.evolve({ status: "saving" }).run(runWrite(write));
    },
    ReviewedVersion: ($, { version }) => {
      const { draft, status } = $.model;

      if (draft === null || Draft.guards.Create(draft) || status !== "conflict") return $.model;

      const row = settledRow($.queries.countdowns, draft.original.id);

      return row?.version !== version || version === draft.original.version
        ? $.model
        : $.evolve({ draft: { ...draft, original: row }, status: null });
    },
    SavedCountdown: ($) => $.evolve({ draft: null, status: null }),
    FailedWrite: ($, { issue }) => $.evolve({ status: issue }),
  },
  view: (h, { draft, status }) => {
    const { countdowns } = h.queries;
    const { locale } = h.props;
    const rows = shownReadValue(countdowns) ?? [];
    const titleId = h.id("countdowns-title");
    const addId = h.id("add-countdown");
    const popupId = countdownEditorId(h);

    return h.section
      .class("settings-panel countdown-settings")
      .attr("aria-labelledby", titleId)
      .children(
        reportReadOutage(h, [countdowns], rows.length > 0),
        SectionHeader(h, {
          title: "Countdowns",
          level: 2,
          headingId: titleId,
          action: DialogTrigger(h, {
            props: { popupId, open: draft?.triggerId === addId },
            element: h.button.id(addId).class("editor-button editor-primary"),
            onPress: () =>
              Message.OpenedCreate({ id: SecureRandom.uuidV4Unsafe(), triggerId: addId }),
          }).children("Add countdown"),
        }),
        AsyncResult.isInitial(countdowns) &&
          h.p.attr("role", "status").children("Loading countdowns…"),
        presentRead(countdowns).state === "error" &&
          h.div.children(
            h.p.class("editor-error").attr("role", "alert").children("Couldn’t load countdowns."),
            h.button
              .class("editor-button")
              .disabled(readWaiting(countdowns))
              .on("click", Message.ClickedReload())
              .children("Reload countdowns"),
          ),
        shownReadValue(countdowns) !== undefined && rows.length === 0 && h.p("No countdowns yet."),
        rows.length > 0 &&
          h.ul.class("countdown-list").children(
            rows.map((row) =>
              h.li.key(row.id).children(
                CountdownDetails(h, row, locale),
                h.div.class("countdown-row-actions").children(
                  (["Edit", "Delete"] as const).map((mode) => {
                    const triggerId = h.id(`${mode.toLowerCase()}-${row.id}`);

                    return DialogTrigger(h, {
                      props: { popupId, open: draft?.triggerId === triggerId },
                      element: h.button
                        .key(mode)
                        .id(triggerId)
                        .class(mode === "Delete" ? "editor-button editor-danger" : "editor-button")
                        .attr("aria-label", `${mode} ${row.name}`)
                        .disabled(!AsyncResult.isSuccess(countdowns)),
                      onPress: Message.OpenedRow({ id: row.id, mode, triggerId }),
                    }).children(mode);
                  }),
                ),
              ),
            ),
          ),
        CountdownEditor(h, draft, status, countdowns, locale),
      );
  },
});

export const CountdownSettings = CountdownSettingsNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      ListCountdowns.layer,
      RefreshCountdowns.layer,
      WriteCountdown.layer,
      HouseholdChanges.layer,
    ).pipe(Layer.provide(CountdownsApi.layer)),
  ),
);
