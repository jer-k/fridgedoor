import { guardConfirmationPress } from "#components/confirmation-press";
import { Alert } from "#components/ui/alert";
import { Button } from "#components/ui/button";
import { Checkbox } from "#components/ui/checkbox";
import { DateDraft, DateInput, checkDate, emptyDateDraft } from "#components/ui/date-input";
import { Dialog } from "#components/ui/dialog";
import { Field } from "#components/ui/field";
import { Grid } from "#components/ui/grid";
import { Select } from "#components/ui/select";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { TimeInput } from "#components/ui/time-input";
import { DiscardQuestion } from "#components/discard-question";
import { CalendarReadFailed } from "../queries/calendar-read-failed.ts";
import { CheckSeriesOccurrence } from "../queries/check-series-occurrence.ts";
import { GetStoredEvent } from "../queries/get-stored-event.ts";
import { ListCalendars } from "../queries/list-calendars.ts";
import { ListEventOccurrences } from "../queries/list-event-occurrences.ts";
import { GetDeparturePreparation } from "../queries/get-departure-preparation.ts";
import { ListDeparturePreparation } from "../queries/list-departure-preparation.ts";
import { ListPreparationChoices } from "../queries/list-preparation-choices.ts";
import { GetEventTravel } from "../queries/get-event-travel.ts";
import { ListDepartures } from "../queries/list-departures.ts";
import { Event, recurrenceKey } from "@fridgedoor/calendar/model";
import {
  GoogleAppointment,
  allocateAppEventUid,
  isEditableSeries,
  StoredEvent,
} from "@fridgedoor/domain/calendar";
import { Queue, Effect, Layer, Option, Result, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Mount, Command, Component, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { CalendarApi } from "#api/services/api";
import { LoadSeriesValidator } from "../services/load-series-validator.ts";
import {
  ScheduleSelection,
  ScheduleTarget,
  proposedSchedule,
  scheduleLabel,
  scheduleTarget,
  unchangedDay,
  unchangedTime,
} from "#domain/calendars/schedule-change";
import { SeriesEditScope, seriesEditorZone } from "#domain/calendars/series-edit";
import "./schedule-review.css";

const Snapshot = Schema.Struct({
  stored: StoredEvent,
  checklist: Schema.NullOr(Schema.String),
  links: Schema.Array(Schema.String),
});

const Write = Schema.Struct({
  selection: ScheduleSelection,
  snapshot: Snapshot,
  target: ScheduleTarget,
  scope: SeriesEditScope,
  undoVersion: Schema.NullOr(Schema.String),
});

const updated = [
  GetStoredEvent,
  GetEventTravel,
  ListEventOccurrences,
  ListCalendars,
  GetDeparturePreparation,
  ListPreparationChoices,
  ListDeparturePreparation,
  ListDepartures,
];

const stale =
  "The event or its checklist changed. Close this review and check the latest schedule.";

const unknown = "The save could not be confirmed. Check the latest schedule before trying again.";

export class SaveScheduleChange extends Command.Service<SaveScheduleChange>()(
  "calendar/SaveScheduleChange",
  {
    args: Write.fields,
    success: Schema.Array(StoredEvent),
    error: Schema.String,
    invalidates: () => updated,
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(Effect.all([CalendarApi, LoadSeriesValidator]), ([api, load]) =>
      Effect.fnUntraced(
        function* ({ selection, snapshot, target, scope, undoVersion }: typeof Write.Type) {
          const { stored, checklist } = snapshot;
          const { occurrence } = selection;
          const { event } = stored.value;
          const params = { calendarId: event.calendarId, uid: event.uid };

          if (selection.calendar.source === "google") {
            const { googleWrites, googleLinkId: linkId } = selection.calendar;

            if (!googleWrites || !linkId || scope !== "this" || checklist !== null)
              return yield* Effect.fail(stale);

            const proposal =
              undoVersion === null
                ? proposedSchedule(selection, stored, target, scope)
                : Result.succeed({ value: event });

            if (Result.isFailure(proposal)) return yield* Effect.fail(proposal.failure);

            const appointment = Schema.decodeUnknownResult(GoogleAppointment)(
              proposal.success.value,
            );

            if (Result.isFailure(appointment))
              return yield* Effect.fail("This event can’t be rescheduled on Google Calendar.");

            const saved = yield* api.calendars.updateGoogleEvent({
              params,
              payload: {
                linkId,
                version: undoVersion ?? stored.version,
                event: appointment.success,
                ...(event.rrule && {
                  scope: "this" as const,
                  recurrenceId: recurrenceKey(occurrence.recurrenceId).replace(
                    /^(instant|date):/u,
                    "",
                  ),
                }),
              },
            });

            return [saved];
          }

          const replace = (
            value: typeof stored.value,
            version: string,
            reviewedPreparationVersion: string | null,
          ) =>
            api.events
              .update({ params, payload: { version, value, reviewedPreparationVersion } })
              .pipe(Effect.map((saved) => [saved]));

          if (undoVersion !== null) return yield* replace(stored.value, undoVersion, null);

          const result = proposedSchedule(selection, stored, target, scope);

          if (Result.isFailure(result)) return yield* Effect.fail(result.failure);

          const { value, draft, zone } = result.success;

          if (!isEditableSeries(stored))
            return yield* replace({ ...stored.value, event: value }, stored.version, checklist);

          const validator = yield* load;
          const uid = scope === "following" ? allocateAppEventUid() : event.uid;

          const edit = validator.prepareSeriesEdit(
            stored,
            occurrence,
            scope,
            draft,
            zone,
            uid,
            value,
          );

          if (Result.isFailure(edit)) return yield* Effect.fail(edit.failure);

          return yield* api.events.edit({
            params,
            payload: { version: stored.version, timeZone: zone, edit: edit.success },
          });
        },
        (save, { selection }) =>
          selection.calendar.source === "google" ? save : save.pipe(Effect.timeout("10 seconds")),
        Effect.mapError((error) => {
          if (Predicate.isString(error)) return error;

          if (
            Predicate.isTagged(error, "Conflict") ||
            Predicate.isTagged(error, "NotFound") ||
            Predicate.isTagged(error, "ReadOnlyCalendar")
          )
            return stale;

          if (
            Predicate.isTagged(error, "SubscriptionFeedError") ||
            Predicate.isTagged(error, "GoogleNotConfigured")
          )
            return "Couldn’t publish to Google. Check calendar access and try again.";

          if (Predicate.isTagged(error, "InvalidCalendarRequest"))
            return "This schedule is invalid. Review the date and time.";

          if (Predicate.isTagged(error, "SeriesValidationUnavailable"))
            return "Couldn’t load repeating event rules. Try again.";

          return unknown;
        }),
      ),
    ),
  ).pipe(Layer.provide(LoadSeriesValidator.layer));
}

const Props = Schema.Struct({
  selection: ScheduleSelection,
  current: Schema.Boolean,
  calendarState: Schema.Literals(["checking", "failed", "ready"]),
  zoneConfirmed: Schema.Boolean,
  triggerId: Schema.String,
  dialogId: Schema.String,
  locale: Schema.String,
});

const Model = Schema.Struct({
  snapshot: Schema.NullOr(Snapshot),
  target: ScheduleTarget,
  date: DateDraft,
  retitled: Schema.Boolean,
  scope: SeriesEditScope,
  busy: Schema.Boolean,
  ignored: Schema.Boolean,
  issue: Schema.NullOr(Schema.String),
  phase: Schema.Literals(["editing", "saved", "restored"]),
  undoVersion: Schema.NullOr(Schema.String),
  acknowledged: Schema.Boolean,
  asking: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  LoadedReview: Snapshot.fields,
  ChangedTarget: ScheduleTarget.fields,
  ChangedDay: { day: Schema.String },
  EditedDate: { input: DateDraft },
  ChangedScope: { scope: SeriesEditScope },
  AcknowledgedLinkLoss: { checked: Schema.Boolean },
  ClickedSave: {},
  IgnoredPress: {},
  RequestedClose: {},
  ClickedClose: {},
  ClickedKeepEditing: {},
  ClickedDiscard: {},
  ClickedRetry: {},
  FinishedWrite: { events: Schema.Array(StoredEvent) },
  FailedWrite: { issue: Schema.String },
});

const GuardSchedulePress = Mount.makeStream(
  "GuardSchedulePress",
  { args: { undo: Schema.Boolean } },
  (button: HTMLElement, { undo }) =>
    Stream.callback<typeof Message.Type>((queue) =>
      Effect.callback<never>((_, signal) => {
        guardConfirmationPress(
          button,
          performance.now() + (undo ? 500 : 0),
          () => Queue.offerUnsafe(queue, Message.IgnoredPress()),
          signal,
        );
      }),
    ),
);

const Events = UiSchema.TaggedEnum({ Closed: { changed: Schema.Boolean }, RequestedRetry: {} });

export { Events as ScheduleReviewEvents, Message as ScheduleReviewMessage };

const sameEvent = Schema.toEquivalence(Event);

const isReadFailure = Schema.is(CalendarReadFailed);

const checking = "Checking the event and checklist…";

const unread = "Couldn’t check the event and checklist.";

const withoutZeroSeconds = (clock: string) => clock.replace(/^(\d\d:\d\d):00$/u, "$1");

const isScope = Schema.is(SeriesEditScope);

const Review = Html.component({
  name: "ScheduleReview",
  props: Props,
  message: Message,
  events: Events,
  model: Model,
  restore: false,
  queries: {
    stored: {
      query: GetStoredEvent,
      args: ({
        props: {
          selection: { occurrence },
        },
      }) => ({ calendarId: occurrence.event.calendarId, uid: occurrence.uid }),
      restore: false,
      dropPrevious: true,
    },
    preparation: {
      query: GetDeparturePreparation,
      args: ({
        props: {
          selection: { occurrence },
        },
      }) => ({ calendarId: occurrence.event.calendarId, uid: occurrence.uid }),
      restore: false,
      dropPrevious: true,
    },
    checked: {
      query: CheckSeriesOccurrence,
      args: ({ props, queries }) => {
        if (!AsyncResult.isSuccess(queries.stored) || !queries.stored.value.value.event.rrule)
          return undefined;

        const stored = queries.stored.value;

        return {
          stored,
          recurrenceId: props.selection.occurrence.recurrenceId,
          timeZone:
            props.selection.calendar.source === "google"
              ? seriesEditorZone(stored.value.event, props.selection.calendar.value.timeZone)
              : props.selection.zone,
        };
      },
      restore: false,
      dropPrevious: true,
    },
  },
});

type Reads = {
  readonly stored: AsyncResult.AsyncResult<typeof StoredEvent.Type, unknown>;
  readonly preparation: AsyncResult.AsyncResult<
    typeof GetDeparturePreparation.success.Type,
    unknown
  >;
  readonly checked: AsyncResult.AsyncResult<typeof CheckSeriesOccurrence.success.Type, unknown>;
};

function settled({ stored, preparation, checked }: Reads) {
  if (
    stored.waiting ||
    preparation.waiting ||
    !AsyncResult.isSuccess(stored) ||
    !AsyncResult.isSuccess(preparation)
  )
    return null;

  const plan = preparation.value;

  if (Predicate.isTagged(plan, "Available") && plan.eventVersion !== stored.value.version)
    return null;

  if (stored.value.value.event.rrule && (checked.waiting || !AsyncResult.isSuccess(checked)))
    return null;

  return {
    stored: stored.value,
    checklist: Predicate.isTagged(plan, "Available") ? plan.version : null,
    links: Predicate.isTagged(plan, "Available") ? plan.items.map((item) => item.title) : [],
  };
}

const dateEntry = (model: typeof Model.Type, locale: string) => ({
  draft: model.date,
  value: model.target.day,
  locale,
  required: true,
});

function entered(model: typeof Model.Type, locale: string) {
  const { value } = checkDate(dateEntry(model, locale));

  return value ? { ...model.target, day: value } : model.target;
}

function status(model: typeof Model.Type, props: typeof Props.Type, queries: Reads) {
  const { snapshot, phase, undoVersion, issue } = model;
  const { selection } = props;
  const { stored, preparation, checked } = queries;

  if (phase === "restored" || (phase === "saved" && undoVersion === null)) return null;

  if (issue === stale || issue === unknown) return issue;

  if (props.calendarState === "failed") return unread;

  if (props.calendarState === "checking") return checking;

  if (!props.current)
    return "The household time zone or calendar changed. Close this review and check the latest schedule.";

  if (!props.zoneConfirmed) return "Waiting for the household time zone.";

  if (
    AsyncResult.isSuccess(stored) &&
    !stored.waiting &&
    AsyncResult.isSuccess(preparation) &&
    !preparation.waiting &&
    Predicate.isTagged(preparation.value, "Available") &&
    preparation.value.eventVersion !== stored.value.version
  )
    return stale;

  const latest = settled(queries);

  if (!latest || !snapshot) {
    if (
      AsyncResult.isFailure(stored) ||
      AsyncResult.isFailure(preparation) ||
      AsyncResult.isFailure(checked)
    )
      return unread;

    return checking;
  }

  if (selection.calendar.source === "google" && latest.checklist !== null)
    return "This event has a departure checklist. Review it before changing the schedule on Google Calendar.";

  if (phase === "saved")
    return latest.stored.version === undoVersion && latest.checklist === null
      ? null
      : "The event or checklist changed. Undo is no longer available.";

  if (latest.stored.version !== snapshot.stored.version || latest.checklist !== snapshot.checklist)
    return stale;

  if (
    latest.stored.value.event.rrule &&
    (!AsyncResult.isSuccess(checked) ||
      checked.value === null ||
      checked.value.version !== latest.stored.version ||
      !sameEvent(checked.value.occurrence.event, selection.occurrence.event))
  )
    return stale;

  const { value: day } = checkDate(dateEntry(model, props.locale));

  if (day === undefined) return null;

  const proposal = proposedSchedule(
    selection,
    snapshot.stored,
    entered(model, props.locale),
    model.scope,
  );

  return Result.isFailure(proposal) ? proposal.failure : null;
}

/**
 * Whether closing would lose a change that could still be saved. Once a save's
 * outcome is unknown, or the event or its checklist has changed or gone, none
 * can.
 */
function discardable(model: typeof Model.Type, props: typeof Props.Type, queries: Reads) {
  const { phase, busy, issue, target, scope, acknowledged } = model;
  const opened = props.selection.target;

  if (phase !== "editing" || busy || issue === unknown) return false;

  const date = checkDate(dateEntry(model, props.locale));

  const changed =
    target.resize !== opened.resize ||
    (date.value === undefined ? date.changed : date.value !== opened.day) ||
    withoutZeroSeconds(target.clock) !== withoutZeroSeconds(opened.clock) ||
    scope !== "this" ||
    acknowledged;

  const gone = Option.getOrUndefined(AsyncResult.error(queries.stored));

  return (
    changed &&
    status(model, props, queries) !== stale &&
    !(isReadFailure(gone) && gone.permanent === true)
  );
}

function titleOf({ phase, issue, target }: typeof Model.Type) {
  if (issue === unknown) return phase === "editing" ? "Save unconfirmed" : "Undo unconfirmed";

  if (phase === "saved") return "Schedule saved";

  if (phase === "restored") return "Original schedule restored";

  return target.resize ? "Resize event" : "Move event";
}

/** What the page is told: whether anything was saved, or may have been. */
const closed = ({ phase, issue }: typeof Model.Type) =>
  Events.Closed({ changed: phase !== "editing" || issue === unknown });

export const ScheduleReviewNoDeps = Review.make({
  init: ({ props }) => ({
    snapshot: null,
    ignored: false,
    target: props.selection.target,
    date: emptyDateDraft,
    retitled: false,
    scope: "this" as const,
    busy: false,
    issue: null,
    phase: "editing" as const,
    undoVersion: null,
    acknowledged: false,
    asking: false,
  }),
  subscriptions: ({ queries, model }) => {
    const data = settled(queries);

    return model.snapshot === null && data
      ? [Subscription.make("schedule-review", Stream.succeed(Message.LoadedReview(data)))]
      : [];
  },
  update: {
    LoadedReview: ($, { stored, checklist, links }) =>
      $.model.snapshot ? $.model : $.evolve({ snapshot: { stored, checklist, links } }),
    ChangedTarget: ($, { day, clock, resize }) => {
      const { busy, issue, target, date, retitled } = $.model;

      if (busy || issue === unknown || issue === stale) return $.model;

      const turned = resize !== target.resize;

      return $.evolve({
        target: { day, clock, resize },
        date: turned || day !== target.day ? emptyDateDraft : date,
        retitled: retitled || turned,
        issue: null,
        acknowledged: false,
      });
    },
    ChangedDay: ($, { day }) =>
      $.model.busy || $.model.issue === unknown || $.model.issue === stale
        ? $.model
        : $.evolve({
            target: { ...$.model.target, day },
            date: emptyDateDraft,
            issue: null,
            acknowledged: false,
          }),
    EditedDate: ($, { input }) => {
      const { busy, issue, date, acknowledged } = $.model;

      if (busy || issue === unknown || issue === stale) return $.model;

      return $.evolve({
        date: input,
        issue: null,
        acknowledged: acknowledged && input.text === date.text,
      });
    },
    ChangedScope: ($, { scope }) =>
      $.model.busy || $.model.issue === unknown || $.model.issue === stale
        ? $.model
        : $.evolve({ scope, issue: null }),
    AcknowledgedLinkLoss: ($, { checked }) => $.evolve({ acknowledged: checked }),
    RequestedClose: ($) => {
      if ($.model.busy) return $.model;

      return discardable($.model, $.props, $.queries)
        ? $.evolve({ asking: true })
        : $.emit(closed($.model));
    },
    ClickedClose: ($) => ($.model.busy ? $.model : $.emit(closed($.model))),
    ClickedKeepEditing: ($) => $.evolve({ asking: false }),
    ClickedDiscard: ($) => $.evolve({ asking: false }).emit(closed($.model)),
    ClickedRetry: ($) => $.emit(Events.RequestedRetry()),
    IgnoredPress: ($) => ($.model.busy ? $.model : $.evolve({ ignored: true })),
    ClickedSave: ($) => {
      const { snapshot, phase, busy, scope, date, acknowledged, undoVersion } = $.model;

      if (
        !snapshot ||
        busy ||
        (phase !== "editing" && undoVersion === null) ||
        status($.model, $.props, $.queries) !== null ||
        (snapshot.links.length > 0 && !acknowledged)
      )
        return $.model;

      const { value: day } = checkDate(dateEntry($.model, $.props.locale));

      if (day === undefined) return $.evolve({ date: { ...date, attempted: true } });

      const target = entered($.model, $.props.locale);

      return $.evolve({
        target,
        date: emptyDateDraft,
        busy: true,
        issue: null,
        ignored: false,
      }).run(
        SaveScheduleChange.make({
          selection: $.props.selection,
          snapshot,
          target,
          scope,
          undoVersion,
        }).pipe(
          Command.match({
            onSuccess: (events) => Message.FinishedWrite({ events }),
            onFailure: (issue) => Message.FailedWrite({ issue }),
          }),
        ),
      );
    },
    FinishedWrite: ($, { events }) => {
      const [saved] = events;
      const { phase, snapshot } = $.model;

      return $.evolve({
        busy: false,
        retitled: true,
        phase: phase === "saved" ? "restored" : "saved",
        undoVersion:
          phase === "editing" &&
          snapshot?.links.length === 0 &&
          !($.props.selection.calendar.source === "google" && snapshot.stored.value.event.rrule) &&
          events.length === 1 &&
          saved?.value.event.uid === snapshot.stored.value.event.uid
            ? saved.version
            : null,
      });
    },
    FailedWrite: ($, { issue }) =>
      $.evolve({ busy: false, issue, retitled: $.model.retitled || issue === unknown }),
  },
  view: (h, model) => {
    const { selection, triggerId, dialogId, locale } = h.props;
    const { phase, busy, snapshot, scope, undoVersion, acknowledged } = model;
    const { occurrence, zone } = selection;
    const editing = phase === "editing";
    const uncertain = model.issue === unknown;
    const writing = editing && !uncertain;
    const frozen = busy || uncertain || model.issue === stale;
    const problem = status(model, h.props, h.queries);
    const links = snapshot?.links ?? [];
    const disabled = problem !== null || (links.length > 0 && !acknowledged);
    const timed = "startInstant" in occurrence;
    const target = model.target;
    const title = titleOf(model);

    const repeated =
      selection.calendar.source === "local" &&
      snapshot !== null &&
      isEditableSeries(snapshot.stored);

    const unbroken = (label: string | null) =>
      label
        ?.split(" · ")
        .flatMap((part, index) => [
          index > 0 && " · ",
          h.span.key(String(index)).class("schedule-range").children(part),
        ]) ?? [];

    const original = scheduleLabel(occurrence, zone, locale);
    const day = dateEntry(model, locale);
    const date = checkDate(day);

    const proposed =
      date.value === undefined
        ? null
        : scheduleLabel(occurrence, zone, locale, entered(model, locale));

    const summary = Stack(h, {
      gap: "small",
      children: [
        Text(h, {
          strong: true,
          element: h.p.attr("dir", "auto"),
          children: [occurrence.event.title?.trim() || "Untitled event"],
        }),
        Text(h, {
          numbers: true,
          children: [
            (phase === "restored" ? "Restored" : "Original") + " · ",
            ...unbroken(original),
          ],
        }),
      ],
    });

    const change =
      writing &&
      timed &&
      Field(h, {
        key: "change",
        label: "Change",
        kind: "popup",
        disabled: frozen,
        control: (field) =>
          Select(h, {
            field,
            value: target.resize ? "resize" : "move",
            options: [
              { value: "move", label: "Move start and end" },
              { value: "resize", label: "Resize from end" },
            ],
            onSelect: (value) =>
              Message.ChangedTarget(scheduleTarget(occurrence, zone, value === "resize")),
          }),
      });

    const when =
      writing &&
      Grid(h, {
        minColumn: "medium",
        children: [
          Field(h, {
            key: "day",
            label: target.resize ? "New end date" : "New start date",
            error: date.error,
            kind: "popup",
            disabled: frozen,
            control: (field) =>
              DateInput(h, {
                field,
                ...day,
                today: Temporal.Now.plainDateISO(zone).toString(),
                onDraft: (input) => Message.EditedDate({ input }),
                onChange: (value) => Message.ChangedDay({ day: value ?? "" }),
              }),
          }),
          timed &&
            Field(h, {
              key: "time",
              label: target.resize ? "New end time" : "New start time",
              kind: "popup",
              disabled: frozen,
              control: (field) =>
                TimeInput(h, {
                  field,
                  required: true,
                  locale,
                  value: target.clock,
                  onChange: (clock) =>
                    Message.ChangedTarget({ ...target, clock: clock ?? target.clock }),
                }),
            }),
        ],
      });

    const proposal =
      phase !== "restored" &&
      proposed !== null &&
      proposed !== original &&
      Text(h, {
        numbers: true,
        children: [
          h.strong.children(editing ? "Proposed · " : uncertain ? "Before undo · " : "Saved · "),
          ...unbroken(proposed),
        ],
      });

    const zoneNote = timed && Text(h, { tone: "muted", children: ["Times in " + zone] });

    const destination =
      selection.calendar.source === "google" &&
      Text(h, {
        children: [
          "Google Calendar · " +
            selection.calendar.value.name +
            (selection.calendar.google ? " · " + selection.calendar.google.calendarId : "") +
            (snapshot?.stored.value.event.rrule ? " · This event only" : ""),
        ],
      });

    const scopePicker =
      writing &&
      repeated &&
      Field(h, {
        key: "scope",
        label: "Apply changes to",
        kind: "popup",
        disabled: frozen,
        control: (field) =>
          Select(h, {
            field,
            value: scope,
            options: [
              { value: "this", label: "This event" },
              { value: "following", label: "This and following" },
              { value: "all", label: "All events" },
            ],
            onSelect: (value) =>
              isScope(value) ? Message.ChangedScope({ scope: value }) : undefined,
          }),
      });

    const splitting =
      writing &&
      repeated &&
      scope === "following" &&
      Text(h, { children: ["Splitting a series cannot be undone here."] });

    const loss =
      writing &&
      links.length > 0 &&
      Field(h, {
        key: "links",
        label: "Remove these preparation links and keep the chores. This can’t be undone.",
        hint: links.join(", "),
        kind: "checkbox",
        disabled: frozen,
        control: (field) =>
          Checkbox(h, {
            field,
            checked: acknowledged,
            onToggle: (checked) => Message.AcknowledgedLinkLoss({ checked }),
          }),
      });

    const unconfirmed =
      selection.calendar.source === "google"
        ? "Close and check Google Calendar before making another change. This schedule may be out of date until the next sync."
        : editing
          ? "The save could not be confirmed. Close and check the latest schedule before making another change."
          : "The undo could not be confirmed. Close and check whether the original schedule was restored.";

    const waiting = problem === checking || problem === unchangedTime || problem === unchangedDay;
    const failure = uncertain ? unconfirmed : (model.issue ?? (waiting ? null : problem));

    const alert = Alert(h, {
      tone: "danger",
      live: true,
      message: busy ? undefined : (failure ?? undefined),
      action:
        !busy && problem === unread
          ? Button(h, { label: "Retry review", onPress: Message.ClickedRetry() })
          : undefined,
    });

    const again =
      model.ignored && !busy && !problem
        ? editing
          ? links.length > 0 && !acknowledged
            ? "Confirm removal of the preparation links before saving."
            : "Review the time, then press Save change again."
          : "To restore the original schedule, press Undo again."
        : "";

    const quiet = Text(h, {
      tone: "muted",
      element: h.p.attr("role", "status"),
      children: [!busy && !model.issue && waiting ? problem : again],
    });

    const reserved = [checking, unchangedTime].map((words) =>
      h.div
        .key(words)
        .class("schedule-reserve")
        .children(Text(h, { tone: "muted", children: [words] })),
    );

    const messages = h.div
      .class("schedule-messages")
      .children(
        ...(editing || undoVersion !== null ? reserved : []),
        h.div.key("message").children(alert, quiet),
      );

    const retitled = h.p
      .class("sr-only")
      .attr("role", "status")
      .children(model.retitled ? title : "");

    const discard = DiscardQuestion(h, {
      open: model.asking && discardable(model, h.props, h.queries),
      onKeep: Message.ClickedKeepEditing(),
      onDiscard: Message.ClickedDiscard(),
    });

    const cancel = Button(h, {
      key: "cancel",
      label: uncertain ? "Close" : editing ? "Cancel" : "Done",
      disabled: busy,
      onPress: Message.ClickedClose(),
    });

    const submit =
      !uncertain &&
      (editing || undoVersion !== null) &&
      h.div
        .key(phase)
        .class("schedule-submit")
        .onMount(GuardSchedulePress({ undo: !editing }))
        .children(
          Button(h, {
            label: editing ? "Save change" : "Undo",
            variant: "primary",
            disabled,
            pending: busy,
            onPress: Message.ClickedSave(),
          }),
        );

    return Dialog(h, {
      id: dialogId,
      triggerId,
      open: true,
      title,
      focusTitle: true,
      onClose: Message.RequestedClose(),
      children: [
        summary,
        change,
        when,
        proposal,
        zoneNote,
        destination,
        scopePicker,
        splitting,
        loss,
        messages,
        retitled,
        discard,
      ],
      actions: () => [cancel, submit],
    });
  },
});

export const ScheduleReview = ScheduleReviewNoDeps.pipe(
  Component.provide(CheckSeriesOccurrence.layer),
);
