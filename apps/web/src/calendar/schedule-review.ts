import { guardConfirmationPress } from "#components/confirmation-press";
import { DiscardQuestion } from "#components/discard-question";
import {
  CalendarReadFailed,
  CheckSeriesOccurrence,
  GetStoredEvent,
  ListCalendars,
  ListEventOccurrences,
} from "#queries/calendar";
import {
  GetDeparturePreparation,
  ListDeparturePreparation,
  ListPreparationChoices,
} from "#queries/departure-preparation";
import { GetEventTravel, ListDepartures } from "#queries/travel";
import { Event, recurrenceKey } from "@fridgedoor/calendar/model";
import {
  GoogleAppointment,
  allocateAppEventUid,
  isEditableSeries,
  StoredEvent,
} from "@fridgedoor/domain/calendar";
import { Queue, Effect, Layer, Option, Result, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Mount, Command, Component, Subscription, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { CalendarApi } from "../services/api.ts";
import { LoadSeriesValidator } from "./load-series-validator.ts";
import {
  ScheduleSelection,
  ScheduleTarget,
  proposedSchedule,
  scheduleLabel,
  scheduleTarget,
} from "./schedule-change.ts";
import { SeriesEditScope, seriesEditorZone } from "./series-edit.ts";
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
  (button: HTMLButtonElement, { undo }) =>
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

function status(model: typeof Model.Type, props: typeof Props.Type, queries: Reads) {
  const { snapshot, phase, undoVersion, issue } = model;
  const { selection } = props;
  const { stored, preparation, checked } = queries;

  if (phase === "restored" || (phase === "saved" && undoVersion === null)) return null;

  if (issue === stale || issue === unknown) return issue;

  if (props.calendarState === "failed") return "Couldn’t check the event and checklist.";

  if (props.calendarState === "checking") return "Checking the event and checklist…";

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
      return "Couldn’t check the event and checklist.";

    return "Checking the event and checklist…";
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

  const proposal = proposedSchedule(selection, snapshot.stored, model.target, model.scope);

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

  const changed =
    target.resize !== opened.resize ||
    target.day !== opened.day ||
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

/** What the page is told: whether anything was saved, or may have been. */
const closed = ({ phase, issue }: typeof Model.Type) =>
  Events.Closed({ changed: phase !== "editing" || issue === unknown });

export const ScheduleReviewNoDeps = Review.make({
  init: ({ props }) => ({
    snapshot: null,
    ignored: false,
    target: props.selection.target,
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
    ChangedTarget: ($, { day, clock, resize }) =>
      $.model.busy || $.model.issue === unknown || $.model.issue === stale
        ? $.model
        : $.evolve({ target: { day, clock, resize }, issue: null, acknowledged: false }),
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
      const { snapshot, phase, busy, scope, target, acknowledged, undoVersion } = $.model;

      if (
        !snapshot ||
        busy ||
        (phase !== "editing" && undoVersion === null) ||
        status($.model, $.props, $.queries) !== null ||
        (snapshot.links.length > 0 && !acknowledged)
      )
        return $.model;

      return $.evolve({ busy: true, issue: null, ignored: false }).run(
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
    FailedWrite: ($, { issue }) => $.evolve({ busy: false, issue }),
  },
  view: (h, model) => {
    const { selection, triggerId, dialogId, locale } = h.props;
    const { target, phase, busy, snapshot, scope, undoVersion } = model;
    const { occurrence, zone } = selection;
    const editing = phase === "editing";
    const problem = status(model, h.props, h.queries);
    const disabled = busy || problem !== null || (!!snapshot?.links.length && !model.acknowledged);

    const timed = "startInstant" in occurrence;

    const repeated =
      selection.calendar.source === "local" &&
      snapshot !== null &&
      isEditableSeries(snapshot.stored);

    const current = scheduleLabel(occurrence, zone, locale);
    const proposed = scheduleLabel(occurrence, zone, locale, target);

    const targetChange = (field: "clock" | "day", value: string) =>
      Message.ChangedTarget({ ...target, [field]: value });

    const uncertain = model.issue === unknown;

    const title = uncertain
      ? editing
        ? "Save unconfirmed"
        : "Undo unconfirmed"
      : editing
        ? target.resize
          ? "Resize event"
          : "Move event"
        : phase === "saved"
          ? "Schedule saved"
          : "Original schedule restored";

    const frozen = busy || model.issue === unknown || model.issue === stale;

    return Dialog(h, {
      props: { open: true, id: dialogId, triggerId, disablePointerDismissal: true },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: () => Message.RequestedClose(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        dialog.portal(h.div)?.children(
          dialog.backdrop(h.div.class("calendar-backdrop")),
          dialog.viewport(h.div.class("calendar-viewport")).children(
            dialog.popup(h.div.class("calendar-details schedule-review")).children(
              dialog.title(h.h2.attr("aria-live", "polite")).children(title),
              h.strong
                .attr("dir", "auto")
                .children(occurrence.event.title?.trim() || "Untitled event"),
              h.p.children((phase === "restored" ? "Restored" : "Original") + " · " + current),
              editing &&
                !uncertain &&
                timed &&
                h.label.class("event-editor-field").children(
                  "Change",
                  h.select
                    .disabled(frozen)
                    .value(target.resize ? "resize" : "move")
                    .on("change", ({ value }) =>
                      Message.ChangedTarget(scheduleTarget(occurrence, zone, value === "resize")),
                    )
                    .children(
                      h.option.attr("value", "move").children("Move start and end"),
                      h.option.attr("value", "resize").children("Resize from end"),
                    ),
                ),
              editing &&
                !uncertain &&
                h.div.class("schedule-fields").children(
                  h.label.class("event-editor-field").children(
                    target.resize ? "New end date" : "New start date",
                    h.input
                      .attr("type", "date")
                      .disabled(frozen)
                      .value(target.day)
                      .on("input", ({ value }) => targetChange("day", value)),
                  ),
                  timed &&
                    h.label.class("event-editor-field").children(
                      target.resize ? "New end time" : "New start time",
                      h.input
                        .attrs({ type: "time", step: "1" })
                        .disabled(frozen)
                        .value(target.clock)
                        .on("input", ({ value }) => targetChange("clock", value)),
                    ),
                ),
              phase !== "restored" &&
                proposed !== null &&
                proposed !== current &&
                h.p
                  .class("schedule-proposal")
                  .children(
                    h.strong.children(
                      editing ? "Proposed · " : uncertain ? "Before undo · " : "Saved · ",
                    ),
                    proposed,
                  ),
              timed && h.p.children("Times in " + zone),
              selection.calendar.source === "google" &&
                h.p
                  .class("schedule-destination")
                  .children(
                    "Google Calendar · ",
                    selection.calendar.value.name,
                    selection.calendar.google && " · " + selection.calendar.google.calendarId,
                    snapshot?.stored.value.event.rrule ? " · This event only" : "",
                  ),
              editing &&
                !uncertain &&
                repeated &&
                h.label.class("event-editor-field").children(
                  "Apply changes to",
                  h.select
                    .disabled(frozen)
                    .value(scope)
                    .on("change", ({ value }) =>
                      isScope(value) ? Message.ChangedScope({ scope: value }) : undefined,
                    )
                    .children(
                      h.option.attr("value", "this").children("This event"),
                      h.option.attr("value", "following").children("This and following"),
                      h.option.attr("value", "all").children("All events"),
                    ),
                ),
              editing &&
                !uncertain &&
                repeated &&
                scope === "following" &&
                h.p.children("Splitting a series cannot be undone here."),
              editing &&
                !uncertain &&
                snapshot &&
                snapshot.links.length > 0 &&
                h.label.class("schedule-loss").children(
                  h.input
                    .attr("type", "checkbox")
                    .checked(model.acknowledged)
                    .disabled(frozen)
                    .on("change", ({ checked }) => Message.AcknowledgedLinkLoss({ checked })),
                  h.span.children(
                    "Remove these preparation links and keep the chores. This can’t be undone. ",
                    snapshot.links.join(", "),
                  ),
                ),
              !busy &&
                (model.issue ?? problem) &&
                h.p
                  .attr("role", "alert")
                  .children(
                    uncertain
                      ? selection.calendar.source === "google"
                        ? "Close and check Google Calendar before making another change. This schedule may be out of date until the next sync."
                        : editing
                          ? "The save could not be confirmed. Close and check the latest schedule before making another change."
                          : "The undo could not be confirmed. Close and check whether the original schedule was restored."
                      : (model.issue ?? problem),
                  ),
              problem === "Couldn’t check the event and checklist." &&
                h.button
                  .class("calendar-action")
                  .on("click", Message.ClickedRetry())
                  .children("Retry review"),
              model.ignored &&
                !busy &&
                !problem &&
                h.p
                  .attr("role", "status")
                  .children(
                    editing
                      ? snapshot?.links.length && !model.acknowledged
                        ? "Confirm removal of the preparation links before saving."
                        : "Review the time, then press Save change again."
                      : "To restore the original schedule, press Undo again.",
                  ),
              h.div.class("schedule-actions").children(
                dialog
                  .initialFocus(h.button.key("cancel").class("calendar-action"))
                  .attr("aria-disabled", busy ? "true" : "false")
                  .on("click", Message.ClickedClose())
                  .children(uncertain ? "Close" : editing ? "Cancel" : "Done"),
                !uncertain &&
                  (editing || undoVersion !== null) &&
                  h.button
                    .key(phase)
                    .class("calendar-action schedule-submit")
                    .attr("aria-disabled", disabled ? "true" : "false")
                    .onMount(GuardSchedulePress({ undo: !editing }))
                    .on("click", Message.ClickedSave())
                    .children(busy ? "Saving…" : editing ? "Save change" : "Undo"),
              ),
              DiscardQuestion(h, {
                open: model.asking && discardable(model, h.props, h.queries),
                onKeep: Message.ClickedKeepEditing(),
                onDiscard: Message.ClickedDiscard(),
              }),
            ),
          ),
        ) ?? View.text(""),
    });
  },
});

export const ScheduleReview = ScheduleReviewNoDeps.pipe(
  Component.provide(CheckSeriesOccurrence.layer),
);
