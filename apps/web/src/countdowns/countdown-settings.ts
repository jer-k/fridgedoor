import { DiscardQuestion } from "#components/discard-question";
import { IconButton } from "#components/ui/icon-button";
import { Stack } from "#components/ui/stack";
import { Row } from "#components/ui/row";
import { Text } from "#components/ui/text";
import { pencil } from "#components/ui/icons/pencil";
import { plus } from "#components/ui/icons/plus";
import { presentRead, shownReadValue } from "#domain/read-outage";
import { reportReadOutage } from "#components/read-outage-notice";
import { readWaiting } from "#queries/retry-failed-read";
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
import { Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { DialogInteraction, DialogTrigger, type ButtonElement } from "effect/ui/kit";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Card } from "#components/ui/card";
import { DateInput, DateDraft, emptyDateDraft, checkDate } from "#components/ui/date-input";
import { Dialog } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Input } from "#components/ui/input";
import { List, ListRow } from "#components/ui/list-row";
import { calendarDateLabel } from "#domain/day-range";
import { CountdownsApi } from "../services/api.ts";
import { HouseholdChanges } from "../services/household-changes.ts";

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

const Closing = Schema.Struct({ draft: Draft, status: Status });

const Message = UiSchema.TaggedEnum({
  ChangedVisibility: { visible: Schema.Boolean },
  ReceivedHouseholdChange: {},
  ClickedReload: {},
  OpenedCreate: {
    id: CountdownId,
    triggerId: Schema.String,
    method: DialogInteraction,
    today: Schema.String,
  },
  OpenedRow: {
    id: CountdownId,
    mode: Schema.Literals(["Edit", "Delete"]),
    triggerId: Schema.String,
    method: DialogInteraction,
    today: Schema.String,
  },
  EditedDate: { input: DateDraft },
  ChangedField: { field: Schema.Literals(["name", "date"]), value: Schema.String },
  RequestedClose: { discard: Schema.Boolean },
  ClickedKeepEditing: {},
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

function changed(draft: typeof Draft.Type, input: typeof DateDraft.Type, locale: string) {
  if (Draft.guards.Delete(draft)) return false;
  const current = checkDate(dateOptions(draft, input, locale));
  const date = current.value ?? current.text;

  return Draft.guards.Create(draft)
    ? draft.name !== "" || date !== ""
    : draft.name !== draft.original.name || date !== draft.original.date;
}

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
  return Stack(h, {
    gap: "xsmall",
    children: [
      Text(h, { element: h.strong.attr("dir", "auto"), strong: true, children: [row.name] }),
      Text(h, {
        element: h.time.attr("datetime", row.date),
        tone: "muted",
        children: [calendarDateLabel(row.date, locale)],
      }),
    ],
  });
}

function editorProblem(draft: typeof Draft.Type, status: typeof Status.Type) {
  if (status === "invalid")
    return "Enter a single-line name of up to 120 characters and a valid date.";

  if (status === "missing") return "This countdown is no longer available.";

  if (status === "unconfirmed")
    return "The server didn’t confirm the change. Retry to send the same request.";

  if (status !== "conflict") return undefined;

  if (Draft.guards.Create(draft))
    return "This countdown may already have been saved. Close this form and check the list before adding it again.";

  return Draft.guards.Delete(draft)
    ? "This countdown changed on another device. Review it before deleting."
    : "This countdown changed on another device. Your draft is still here.";
}

function ConflictReview(
  h: Html.H<Message>,
  draft: Exclude<typeof Draft.Type, { readonly _tag: "Create" }>,
  result: AsyncResult.AsyncResult<ReadonlyArray<Countdown>, unknown>,
  locale: string,
) {
  const current = settledRow(result, draft.original.id);

  if (current === null) return Text(h, { children: ["This countdown is no longer available."] });

  if (current !== undefined && current.version !== draft.original.version) {
    const review = Button(h, {
      label: Draft.guards.Delete(draft) ? "Review this countdown" : "Keep editing my draft",
      onPress: Message.ReviewedVersion({ version: current.version }),
    });

    return Stack(h, {
      element: h.div.key("conflict"),
      gap: "small",
      children: [
        Text(h, { strong: true, children: ["Current version"] }),
        CountdownDetails(h, current, locale),
        Row(h, { justify: "end", children: [review] }),
      ],
    });
  }

  if (readWaiting(result))
    return Text(h, {
      element: h.p.attr("role", "status"),
      children: ["Loading the current version…"],
    });

  const reload = Button(h, { label: "Reload current version", onPress: Message.ClickedReload() });

  return Row(h, { justify: "end", children: [reload] });
}

const countdownEditorId = (h: Html.H<Message>) => h.id("countdown-editor");

/** What the editor shows: the open draft, or the one still fading out. */
interface EditorState {
  readonly dateDraft: typeof DateDraft.Type;
  readonly draft: typeof Draft.Type | null;
  readonly closing: typeof Closing.Type | null;
  readonly asking: boolean;
  readonly status: typeof Status.Type;
  readonly openMethod: DialogInteraction | null;
  readonly today: string;
}

function dateOptions(shown: typeof Draft.Type, draft: typeof DateDraft.Type, locale: string) {
  const usesYearZero = Draft.guards.Edit(shown) && shown.original.date.startsWith("0000-");

  return {
    value: Draft.guards.Delete(shown) ? null : shown.date || null,
    draft,
    locale,
    required: true,
    min: usesYearZero ? "0000-01-01" : "0001-01-01",
    max: "9999-12-31",
  };
}

/** Explain the range only when the text already describes a calendar day. */
function dateError(options: ReturnType<typeof dateOptions>) {
  const bounded = checkDate(options);

  if (bounded.error === undefined) return undefined;
  const { draft, value, locale, required } = options;
  const typed = checkDate({ draft, value, locale, required });

  return typed.error ?? bounded.error;
}

function CountdownEditor(
  h: Html.H<Message>,
  { draft, dateDraft, closing, asking, status: openStatus, openMethod, today }: EditorState,
  result: AsyncResult.AsyncResult<ReadonlyArray<Countdown>, unknown>,
  locale: string,
) {
  const shown = draft ?? closing?.draft;

  if (shown === undefined) return null;

  const status = draft === null ? (closing?.status ?? null) : openStatus;

  const removing = Draft.guards.Delete(shown);
  const busy = status === "saving";
  const retrying = status === "unconfirmed";
  const canSubmit = status === null || status === "invalid";
  const locked = busy || retrying || status === "missing";
  const options = dateOptions(shown, dateDraft, locale);
  const error = dateError(options);
  const action = removing ? "Delete" : "Save";
  const problem = editorProblem(shown, status);

  const title = removing ? "Delete date?" : Draft.guards.Edit(shown) ? "Edit date" : "New date";

  const nameField =
    !Draft.guards.Delete(shown) &&
    Field(h, {
      key: "name",
      label: "Name",
      disabled: locked,
      control: (field) =>
        Input(h, {
          field,
          value: shown.name,
          maxLength: 120,
          onInput: (value) => Message.ChangedField({ field: "name", value }),
        }),
    });

  const dateField =
    !Draft.guards.Delete(shown) &&
    Field(h, {
      key: "date",
      label: "Date",
      error,
      kind: "popup",
      disabled: locked,
      control: (field) =>
        DateInput(h, {
          field,
          ...options,
          today,
          onDraft: (input) => Message.EditedDate({ input }),
          onChange: (value) => Message.ChangedField({ field: "date", value: value ?? "" }),
        }),
    });

  const alert = Alert(h, { tone: "danger", live: true, message: problem });

  const progress =
    busy &&
    Text(h, {
      element: h.p.attr("role", "status"),
      children: [removing ? "Deleting…" : "Saving…"],
    });

  const review =
    status === "conflict" &&
    !Draft.guards.Create(shown) &&
    ConflictReview(h, shown, result, locale);

  const descriptionId = h.id("countdown-delete-description");

  const description =
    Draft.guards.Delete(shown) &&
    Text(h, {
      element: h.p.id(descriptionId),
      children: [
        "Permanently delete ",
        h.strong.attr("dir", "auto").children(shown.original.name),
        " on ",
        h.time
          .attr("datetime", shown.original.date)
          .children(calendarDateLabel(shown.original.date, locale)),
        "?",
      ],
    });

  return Dialog(h, {
    id: countdownEditorId(h),
    open: draft !== null,
    title,
    triggerId: removing && busy ? h.id("add-countdown") : draft?.triggerId,
    openMethod,
    keepOpenOnOutsidePress: true,
    onClose: Message.RequestedClose({ discard: false }),
    onSubmit: Message.SubmittedCountdown(),
    children: [
      description,
      nameField,
      dateField,
      alert,
      progress,
      review,
      DiscardQuestion(h, {
        open: asking,
        unconfirmed: retrying,
        onKeep: Message.ClickedKeepEditing(),
        onDiscard: Message.RequestedClose({ discard: true }),
      }),
    ],
    actions: (close) => {
      const cancel = Button(h, {
        key: "cancel",
        label: retrying ? "Close" : "Cancel",
        ...(retrying ? { part: close } : { onPress: Message.RequestedClose({ discard: true }) }),
        disabled: busy,
        describedBy: removing ? descriptionId : undefined,
      });

      const submit = Button(h, {
        key: "submit",
        label: retrying ? (removing ? "Retry delete" : "Retry save") : action,
        accessibleLabel: retrying ? undefined : `${action} countdown`,
        variant: removing ? "danger" : "primary",
        type: retrying ? "button" : "submit",
        onPress: retrying ? Message.RetriedWrite() : undefined,
        disabled: !canSubmit && !retrying,
        pending: busy,
      });

      return [cancel, submit];
    },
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

/**
 * How the dialog is told Delete was pressed. After a touch it focuses no
 * control, but the confirmation starts on Cancel, so a tap counts as a mouse
 * press.
 */
const confirmationOpenMethod = (method: DialogInteraction): DialogInteraction =>
  method === "touch" ? "mouse" : method;

export const CountdownSettingsNoDeps = Html.component({
  name: "CountdownSettings",
  props: Schema.Struct({ locale: Schema.String, timeZone: Schema.String }),
  model: Schema.Struct({
    visible: Schema.Boolean,
    draft: Schema.NullOr(Draft),
    dateDraft: DateDraft,
    closing: Schema.NullOr(Closing),
    asking: Schema.Boolean,
    status: Status,
    openMethod: Schema.NullOr(DialogInteraction),
    today: Schema.String,
  }),
  message: Message,
  queries: { countdowns: { query: ListCountdowns, args: () => ({}) } },
  restore: false,
}).make({
  init: () => ({
    visible: false,
    draft: null,
    dateDraft: emptyDateDraft,
    closing: null,
    asking: false,
    status: null,
    openMethod: null,
    today: "",
  }),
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
    OpenedCreate: ($, { id, triggerId, method, today }) =>
      $.model.draft === null
        ? $.evolve({
            dateDraft: emptyDateDraft,
            draft: Draft.Create({ id, triggerId, name: "", date: "" }),
            status: null,
            openMethod: method,
            today,
          })
        : $.model,
    OpenedRow: ($, { mode, id, triggerId, method, today }) => {
      if ($.model.draft !== null) return $.model;

      const row = AsyncResult.getOrElse($.queries.countdowns, () => []).find(
        (item) => item.id === id,
      );

      if (row === undefined) return $.model;

      return $.evolve({
        dateDraft: emptyDateDraft,
        draft:
          mode === "Delete"
            ? Draft.Delete({ original: row, triggerId })
            : Draft.Edit({ original: row, triggerId, name: row.name, date: row.date }),
        status: null,
        openMethod: mode === "Delete" ? confirmationOpenMethod(method) : method,
        today,
      });
    },
    EditedDate: ($, { input }) =>
      $.model.status === "saving" ||
      $.model.status === "unconfirmed" ||
      $.model.status === "missing"
        ? $.model
        : $.evolve({
            dateDraft: input,
            status: $.model.status === "invalid" ? null : $.model.status,
          }),
    ChangedField: ($, { field, value }) => {
      const { draft, status } = $.model;

      return draft === null ||
        Draft.guards.Delete(draft) ||
        status === "saving" ||
        status === "unconfirmed" ||
        status === "missing"
        ? $.model
        : $.evolve({
            dateDraft: field === "date" ? emptyDateDraft : $.model.dateDraft,
            draft: { ...draft, [field]: value },
            status: status === "invalid" ? null : status,
          });
    },
    RequestedClose: ($, { discard }) => {
      const { draft, status } = $.model;

      if (status === "saving" || draft === null) return $.model;

      if (
        !discard &&
        (status === "unconfirmed" || changed(draft, $.model.dateDraft, $.props.locale))
      )
        return $.evolve({ asking: true });

      return $.evolve({
        draft: null,
        closing: { draft, status },
        status: null,
        asking: false,
      });
    },
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    SubmittedCountdown: ($) => {
      const { draft, status } = $.model;

      if ($.model.asking || draft === null || (status !== null && status !== "invalid"))
        return $.model;

      const date = checkDate(dateOptions(draft, $.model.dateDraft, $.props.locale));

      if (!Draft.guards.Delete(draft) && !date.value)
        return $.evolve({
          dateDraft: { ...$.model.dateDraft, attempted: true },
          status: draft.name.trim() === "" ? "invalid" : null,
        });
      const resolved = Draft.guards.Delete(draft) ? draft : { ...draft, date: date.value ?? "" };
      const write = writeRequest(resolved);

      return write === null
        ? $.evolve({ status: "invalid" })
        : $.evolve({ draft: resolved, dateDraft: emptyDateDraft, status: "saving" }).run(
            runWrite(write),
          );
    },
    RetriedWrite: ($) => {
      const { draft, status } = $.model;

      if ($.model.asking || draft === null || status !== "unconfirmed") return $.model;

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
    SavedCountdown: ($) =>
      $.evolve({
        draft: null,
        closing: $.model.draft === null ? null : { draft: $.model.draft, status: $.model.status },
        status: null,
      }),
    FailedWrite: ($, { issue }) => $.evolve({ status: issue }),
  },
  view: (h, model) => {
    const { draft } = model;
    const { countdowns } = h.queries;
    const { locale, timeZone } = h.props;
    const rows = shownReadValue(countdowns) ?? [];
    const addId = h.id("add-countdown");
    const popupId = countdownEditorId(h);
    const today = () => Temporal.Now.plainDateISO(timeZone).toString();

    const trigger =
      (
        triggerId: string,
        opened: (method: DialogInteraction) => Message,
      ): ((element: ButtonElement<Message>) => ButtonElement<Message>) =>
      (element) =>
        DialogTrigger(h, {
          element,
          props: { popupId, open: draft?.triggerId === triggerId },
          onPress: ({ method }) => opened(method),
        });

    const add = IconButton(h, {
      id: addId,
      label: "Add countdown",
      icon: plus,
      part: trigger(addId, (method) =>
        Message.OpenedCreate({
          id: SecureRandom.uuidV4Unsafe(),
          triggerId: addId,
          method,
          today: today(),
        }),
      ),
    });

    const loading =
      AsyncResult.isInitial(countdowns) &&
      Text(h, {
        element: h.p.attr("role", "status"),
        tone: "muted",
        children: ["Loading countdowns…"],
      });

    const reload = Button(h, {
      label: "Reload countdowns",
      pending: readWaiting(countdowns),
      onPress: Message.ClickedReload(),
    });

    const loadAlert = Alert(h, {
      tone: "danger",
      live: true,
      message: presentRead(countdowns).state === "error" ? "Couldn’t load countdowns." : undefined,
      action: reload,
    });

    const empty =
      shownReadValue(countdowns) !== undefined &&
      rows.length === 0 &&
      Text(h, { tone: "muted", children: ["No countdowns yet."] });

    const list =
      rows.length > 0 &&
      List(h, {
        children: rows.map((row) => {
          const [edit, remove] = (["Edit", "Delete"] as const).map((mode) => {
            const triggerId = h.id(`${mode.toLowerCase()}-${row.id}`);

            const open = trigger(triggerId, (method) =>
              Message.OpenedRow({ id: row.id, mode, triggerId, method, today: today() }),
            );

            const common = {
              key: mode,
              id: triggerId,
              disabled: !AsyncResult.isSuccess(countdowns),
              part: open,
            };

            return mode === "Edit"
              ? IconButton(h, { ...common, icon: pencil, label: `Edit ${row.name}` })
              : Button(h, {
                  ...common,
                  label: mode,
                  accessibleLabel: `Delete ${row.name}`,
                  variant: "danger",
                });
          });

          return ListRow(h, {
            key: row.id,
            title: row.name,
            detail: calendarDateLabel(row.date, locale),
            trailing: Row(h, { justify: "end", gap: "small", children: [edit, remove] }),
          });
        }),
      });

    const card = Card(h, {
      title: "Countdowns",
      headingLevel: 3,
      action: add,
      children: [Stack(h, { children: [loading, loadAlert, empty, list] })],
    });

    const editor = CountdownEditor(h, model, countdowns, locale);

    return h.div
      .class("settings-card")
      .children(reportReadOutage(h, [countdowns], rows.length > 0), card, editor);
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
