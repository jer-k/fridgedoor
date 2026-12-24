import { readWaiting } from "#queries/retry-failed-read";
import {
  CheckSeriesOccurrence,
  GetStoredEvent,
  ListCalendars,
  ListEventOccurrences,
  type CalendarReadFailed,
  type CheckedSeriesOccurrence,
} from "#queries/calendar";
import {
  DateString,
  Event,
  Occurrence,
  recurrenceKey,
  TimeValue,
  TimeZone,
} from "@fridgedoor/calendar/model";
import {
  allocateAppEventUid,
  GoogleAppointment,
  GoogleTarget,
  isAppEventUid,
  isEditableEvent,
  isEditableSeries,
  isEligibleForLocalEditor,
  isLocalEditCalendar,
  isRepeatPresetRule,
  LocalEventRemoval,
  RepeatFrequency,
  StoredCalendar,
  StoredEvent,
} from "@fridgedoor/domain/calendar";
import { Id, Version } from "@fridgedoor/domain/shared";
import { Effect, Layer, Match, Predicate, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema, View } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Button, Dialog, Drawer } from "effect/ui/kit";
import { CalendarApi } from "../services/api.ts";
import {
  buildEvent,
  draftFromEvent,
  EventDraft,
  eventEditorZone,
  matchesEditableOccurrence,
  OpenEventEditor,
  sameTiming,
} from "./event-draft.ts";
import { LoadSeriesValidator, type SeriesValidationUnavailable } from "./load-series-validator.ts";
import { SeriesEditScope, seriesEditorZone, seriesScheduleAnchor } from "./series-edit.ts";
import "./event-editor.css";

export const EventEditorEvents = UiSchema.TaggedEnum({ ClickedEditEvent: OpenEventEditor.fields });

const sameEvent = Schema.toEquivalence(Event);

const EditActionProps = Schema.Struct({
  occurrence: Occurrence,
  calendar: StoredCalendar,
  timeZone: Schema.String,
  triggerId: Schema.String,
});

export const EditActionMessage = UiSchema.TaggedEnum({ PressedEdit: {} });

type StoredRead = AsyncResult.AsyncResult<typeof StoredEvent.Type, CalendarReadFailed>;

type SeriesCheck = AsyncResult.AsyncResult<
  typeof CheckedSeriesOccurrence.Type | null,
  SeriesValidationUnavailable
>;

function selectedOriginal(
  { occurrence, calendar }: typeof EditActionProps.Type,
  stored: StoredRead,
) {
  if (!AsyncResult.isSuccess(stored)) return undefined;

  const { event } = stored.value.value;

  return (isLocalEditCalendar(calendar, occurrence.event.calendarId) ||
    (calendar.googleWrites &&
      calendar.value.id === occurrence.event.calendarId &&
      !event.exdates &&
      !event.rdates)) &&
    event.calendarId === occurrence.event.calendarId &&
    event.uid === occurrence.uid
    ? stored.value
    : undefined;
}

function editTarget(props: typeof EditActionProps.Type, stored: StoredRead, checked: SeriesCheck) {
  const original = selectedOriginal(props, stored);

  if (original === undefined) return undefined;

  const { occurrence, calendar, timeZone, triggerId } = props;
  const { event } = original.value;

  if (event.rrule === undefined) {
    if (!matchesEditableOccurrence(original, occurrence)) return undefined;

    const zone = eventEditorZone(event, timeZone);

    return {
      event,
      original,
      zone,
      triggerId,
      ...(calendar.googleWrites && { googleLinkId: calendar.googleLinkId }),
    };
  }

  if (!AsyncResult.isSuccess(checked) || checked.value === null) return undefined;

  const zone = seriesEditorZone(event, calendar.value.timeZone);
  const effective = checked.value.occurrence;

  if (
    checked.value.version !== original.version ||
    checked.value.timeZone !== zone ||
    effective.id !== occurrence.id ||
    !sameEvent(effective.event, occurrence.event)
  ) {
    return undefined;
  }

  return {
    ...(calendar.googleWrites && { googleLinkId: calendar.googleLinkId }),
    event: effective.event,
    original,
    recurrenceId: effective.recurrenceId,
    zone,
    triggerId,
  };
}

/** Use the authoritative master and exceptions to decide whether this occurrence can be edited. */
export const EditLocalEventActionNoDeps = Html.component({
  name: "EditLocalEventAction",
  props: EditActionProps,
  model: Schema.Null,
  message: EditActionMessage,
  events: EventEditorEvents,
  restore: false,
  queries: {
    stored: {
      query: GetStoredEvent,
      args: ({ props: { occurrence } }) => ({
        calendarId: occurrence.event.calendarId,
        uid: occurrence.uid,
      }),
      restore: false,
      dropPrevious: true,
    },
    checked: {
      query: CheckSeriesOccurrence,
      args: ({ props, queries }) => {
        const stored = selectedOriginal(props, queries.stored);

        if (
          stored === undefined ||
          !(isEditableSeries(stored) || (props.calendar.googleWrites && stored.value.event.rrule))
        )
          return undefined;

        return {
          stored,
          recurrenceId: props.occurrence.recurrenceId,
          timeZone: seriesEditorZone(stored.value.event, props.calendar.value.timeZone),
        };
      },
      restore: false,
      dropPrevious: true,
    },
  },
}).make({
  init: () => null,
  update: {
    PressedEdit: ($) => {
      const { stored, checked } = $.queries;

      if (stored.waiting || checked.waiting) return $.model;

      const target = editTarget($.props, stored, checked);

      if (target === undefined) return $.model;

      const { event, ...editor } = target;

      return $.emit(
        EventEditorEvents.ClickedEditEvent({
          ...editor,
          initial: draftFromEvent(event, editor.zone),
        }),
      );
    },
  },
  view: (h) => {
    const { stored, checked } = h.queries;

    if (AsyncResult.isFailure(checked)) {
      return h.span
        .attr("role", "status")
        .children("Couldn’t load repeat editing. Reload Calendar to try again.");
    }

    if (editTarget(h.props, stored, checked) === undefined) return h.span();

    return Button(h, {
      props: { disabled: readWaiting(stored) || readWaiting(checked), focusableWhenDisabled: true },
      onPress: EditActionMessage.PressedEdit(),
    })
      .class("calendar-action")
      .attr("aria-haspopup", "dialog")
      .children("Edit event");
  },
});

export const EditLocalEventAction = EditLocalEventActionNoDeps.pipe(
  Component.provide(CheckSeriesOccurrence.layer),
);

const WriteError = Schema.Literals([
  "unconfirmed",
  "rejected",
  "conflict",
  "missing",
  "read-only",
  "invalid",
  "unavailable",
]);

const isWriteError = Schema.is(WriteError);

function writeError(error: { readonly _tag: string }): typeof WriteError.Type {
  if (Predicate.isTagged(error, "Conflict")) return "conflict";

  if (Predicate.isTagged(error, "NotFound")) return "missing";

  if (Predicate.isTagged(error, "ReadOnlyCalendar")) return "read-only";

  if (Predicate.isTagged(error, "InvalidCalendarRequest")) return "invalid";

  return "unavailable";
}

function googleFailure(error: { readonly _tag: string }): typeof WriteError.Type {
  if (
    Predicate.isTagged(error, "SubscriptionFeedError") ||
    Predicate.isTagged(error, "GoogleNotConfigured")
  )
    return "rejected";
  const failure = writeError(error);

  return failure === "unavailable" ? "unconfirmed" : failure;
}

const googleSlot = (id: TimeValue) => recurrenceKey(id).replace(/^(instant|date):/u, "");

const SaveLocalEventArgs = Schema.Struct({
  googleTarget: Schema.optionalKey(GoogleTarget),
  googleLinkId: Schema.optionalKey(Id),
  event: Event,
  version: Schema.NullOr(Version),
});

export class SaveLocalEvent extends Command.Service<SaveLocalEvent>()("calendar/SaveLocalEvent", {
  args: SaveLocalEventArgs.fields,
  success: Schema.Void,
  error: WriteError,
  invalidates: ({ event: { calendarId, uid } }) => [
    ListCalendars,
    ListEventOccurrences,
    GetStoredEvent.entry({ calendarId, uid }),
  ],
}) {
  static readonly layer = this.toLayer(
    Effect.map(CalendarApi, (api) =>
      Effect.fnUntraced(
        function* ({ event, version, googleLinkId, googleTarget }: typeof SaveLocalEventArgs.Type) {
          const { calendarId, uid } = event;

          if (googleLinkId !== undefined) {
            const appointment = Schema.decodeUnknownResult(GoogleAppointment)(event);

            if (Result.isFailure(appointment)) return yield* Effect.fail("invalid" as const);
            const payload = { linkId: googleLinkId, event: appointment.success };

            if (version === null) {
              if (!isAppEventUid(uid)) return yield* Effect.fail("invalid" as const);
              yield* api.calendars
                .createGoogleEvent({
                  params: { calendarId },
                  payload: { ...payload, requestId: uid.slice("fridgedoor-".length) },
                })
                .pipe(Effect.mapError(googleFailure));
            } else {
              yield* api.calendars
                .updateGoogleEvent({
                  params: { calendarId, uid },
                  payload: { ...payload, version, ...googleTarget },
                })
                .pipe(Effect.mapError(googleFailure));
            }

            return;
          }

          if (!isEligibleForLocalEditor(event)) return yield* Effect.fail("read-only" as const);

          if (
            event.rrule !== undefined &&
            (version !== null || !isAppEventUid(uid) || !isRepeatPresetRule(event.rrule))
          ) {
            return yield* Effect.fail("read-only" as const);
          }

          const calendar = yield* api.calendars.get({ params: { calendarId } });

          if (!isLocalEditCalendar(calendar, calendarId)) {
            return yield* Effect.fail("read-only" as const);
          }

          if (version === null) {
            yield* api.events.create({ params: { calendarId }, payload: { event, overrides: [] } });

            return;
          }

          const params = { calendarId, uid };
          const current = yield* api.events.get({ params });

          if (current.version !== version) return yield* Effect.fail("conflict" as const);

          if (
            !isEditableEvent(current) ||
            current.value.event.calendarId !== calendarId ||
            current.value.event.uid !== uid
          ) {
            return yield* Effect.fail("read-only" as const);
          }

          yield* api.events.update({
            params,
            payload: { value: { ...current.value, event }, version },
          });
        },
        Effect.mapError((error) => (isWriteError(error) ? error : writeError(error))),
      ),
    ),
  );
}

const SaveSeriesArgs = Schema.Struct({
  uid: Id,
  version: Version,
  timeZone: TimeZone,
  recurrenceId: TimeValue,
  scope: SeriesEditScope,
  draft: EventDraft,
});

const SeriesWriteError = Schema.Union([WriteError, Schema.Struct({ message: Schema.String })]);

export class SaveRepeatingEvent extends Command.Service<SaveRepeatingEvent>()(
  "calendar/SaveRepeatingEvent",
  {
    args: SaveSeriesArgs.fields,
    success: Schema.Void,
    error: SeriesWriteError,
    invalidates: () => [ListCalendars, ListEventOccurrences, GetStoredEvent],
  },
) {
  static readonly layerNoDeps = this.toLayer(
    Effect.map(Effect.all([CalendarApi, LoadSeriesValidator]), ([api, load]) =>
      Effect.fnUntraced(function* ({
        draft,
        uid,
        version,
        timeZone,
        recurrenceId,
        scope,
      }: typeof SaveSeriesArgs.Type) {
        const { calendarId } = draft;
        const params = { calendarId, uid };

        const calendar = yield* api.calendars
          .get({ params: { calendarId } })
          .pipe(Effect.mapError(writeError));

        if (!isLocalEditCalendar(calendar, calendarId))
          return yield* Effect.fail("read-only" as const);

        const current = yield* api.events.get({ params }).pipe(Effect.mapError(writeError));
        const { event } = current.value;

        if (current.version !== version) return yield* Effect.fail("conflict" as const);

        if (event.calendarId !== calendarId || event.uid !== uid || !isEditableSeries(current)) {
          return yield* Effect.fail("read-only" as const);
        }

        if (timeZone !== seriesEditorZone(event, calendar.value.timeZone)) {
          return yield* Effect.fail("conflict" as const);
        }

        const validator = yield* load.pipe(
          Effect.mapError(() => ({
            message: "Couldn’t load repeat editing. Your draft is still here.",
          })),
        );

        const selected = validator.seriesOccurrence(current, recurrenceId, timeZone);

        if (selected === undefined) {
          return yield* Effect.fail("read-only" as const);
        }

        const newUid = scope === "following" ? allocateAppEventUid() : uid;

        const edit = validator.prepareSeriesEdit(current, selected, scope, draft, timeZone, newUid);

        if (Result.isFailure(edit)) return yield* Effect.fail({ message: edit.failure });

        yield* api.events
          .edit({ params, payload: { version, timeZone, edit: edit.success } })
          .pipe(Effect.mapError(writeError));
      }),
    ),
  );

  static readonly layer = this.layerNoDeps.pipe(Layer.provide(LoadSeriesValidator.layer));
}

const EventRemovalScope = Schema.Literals(["one-off", "occurrence", "series"]);

type EventRemovalScope = typeof EventRemovalScope.Type;

export class RemoveLocalEvent extends Command.Service<RemoveLocalEvent>()(
  "calendar/RemoveLocalEvent",
  {
    args: {
      calendarId: Id,
      uid: Id,
      payload: LocalEventRemoval,
      googleLinkId: Schema.optionalKey(Id),
    },
    success: Schema.Void,
    error: WriteError,
    invalidates: ({ calendarId, uid }) => [
      ListCalendars,
      ListEventOccurrences,
      GetStoredEvent.entry({ calendarId, uid }),
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(CalendarApi, (api) => ({ calendarId, uid, payload, googleLinkId }) => {
      const params = { calendarId, uid };

      if (googleLinkId !== undefined) {
        const target: typeof GoogleTarget.Type = Match.value(payload).pipe(
          Match.discriminator("scope")("occurrence", ({ recurrenceId }) => ({
            scope: "this" as const,
            recurrenceId: googleSlot(recurrenceId),
          })),
          Match.discriminator("scope")("series", () => ({ scope: "series" as const })),
          Match.orElse(() => ({})),
        );

        return api.calendars
          .deleteGoogleEvent({
            params,
            query: { linkId: googleLinkId, version: payload.version, ...target },
          })
          .pipe(Effect.mapError(googleFailure));
      }

      return api.events.removeLocal({ params, payload }).pipe(
        Effect.mapError(writeError),
        Effect.catch(
          Effect.fnUntraced(function* (failure) {
            if (failure !== "unavailable") return yield* Effect.fail(failure);

            const result = yield* Effect.result(api.events.get({ params }));

            if (Result.isFailure(result)) {
              if (Predicate.isTagged(result.failure, "NotFound")) {
                if (payload.scope !== "occurrence") return;

                return yield* Effect.fail("missing" as const);
              }

              return yield* Effect.fail("unavailable" as const);
            }

            if (result.success.version === payload.version) {
              return yield* Effect.fail("unavailable" as const);
            }

            if (payload.scope === "occurrence") {
              const key = recurrenceKey(payload.recurrenceId);

              if (
                result.success.value.overrides.some(
                  (entry) => entry.cancelled && recurrenceKey(entry.recurrenceId) === key,
                )
              )
                return;
            }

            return yield* Effect.fail("conflict" as const);
          }),
        ),
      );
    }),
  );
}

const TextField = Schema.Literals([
  "title",
  "location",
  "description",
  "startDate",
  "startTime",
  "endDate",
  "endTime",
]);

const Message = UiSchema.TaggedEnum({
  AllocatedEventId: { uid: Id },
  ChangedField: { field: TextField, value: Schema.String },
  ChangedCalendar: { calendarId: Id },
  ChangedRepeat: { repeat: EventDraft.fields.repeat },
  ChoseScope: { scope: SeriesEditScope },
  ToggledAllDay: { allDay: Schema.Boolean },
  RequestedClose: {},
  SubmittedEvent: {},
  SucceededSave: {},
  FailedSave: { error: WriteError },
  RejectedSeriesEdit: { message: Schema.String },
  ChoseRemoval: { scope: EventRemovalScope },
  ClosedRemovalConfirmation: {},
  ConfirmedRemoval: {},
  FailedRemoval: { error: WriteError },
});

const SaveAppointment = Html.ref("SaveAppointment", "button");

const AllocateEventId = Command.make("calendar/AllocateEventId", {}, () =>
  Effect.sync(() => Message.AllocatedEventId({ uid: allocateAppEventUid() })),
);

export const LocalEventEditorEvents = UiSchema.TaggedEnum({ Closed: {} });

const EditorProps = Schema.Struct({
  ...OpenEventEditor.fields,
  addTriggerId: Schema.optionalKey(Schema.String),
  calendars: Schema.Array(StoredCalendar),
});

const EditorFailure = Schema.Literals([...WriteError.literals, "retry-failed", "review-google"]);

type EditorFailure = typeof EditorFailure.Type;

function uncertain(
  failure: EditorFailure | null | undefined,
): failure is "unconfirmed" | "retry-failed" | "review-google" {
  return failure === "unconfirmed" || failure === "retry-failed" || failure === "review-google";
}

/** A rejected retry says nothing about whether the original Google request committed. */
function afterFailure(
  previous: EditorFailure | null,
  error: typeof WriteError.Type,
): EditorFailure {
  if (!uncertain(previous) || error === "unconfirmed") return error;

  return error === "conflict" || error === "missing" ? "review-google" : "retry-failed";
}

const EditorModel = Schema.Struct({
  uid: Schema.NullOr(Id),
  draft: EventDraft,
  scope: Schema.NullOr(SeriesEditScope),
  seriesDrafts: Schema.Struct({
    this: Schema.optionalKey(EventDraft),
    following: Schema.optionalKey(EventDraft),
    all: Schema.optionalKey(EventDraft),
  }),
  saving: Schema.Boolean,
  validation: Schema.NullOr(Schema.String),
  failure: Schema.NullOr(EditorFailure),
  removal: Schema.NullOr(
    Schema.Struct({
      scope: EventRemovalScope,
      open: Schema.Boolean,
      failure: Schema.NullOr(EditorFailure),
    }),
  ),
});

function destination({ googleLinkId }: typeof EditorProps.Type) {
  return googleLinkId === undefined ? {} : { googleLinkId };
}

function matchesDestination(
  calendar: typeof StoredCalendar.Type,
  id: string,
  linkId: string | undefined,
) {
  return linkId === undefined
    ? isLocalEditCalendar(calendar, id)
    : calendar.value.id === id && calendar.googleWrites && calendar.googleLinkId === linkId;
}

const unavailable = "This calendar is no longer available for editing.";

function saveError(failure: EditorFailure, editing: boolean) {
  switch (failure) {
    case "review-google":
      return "Google save unconfirmed. The event or calendar changed. Check Google Calendar before making another change.";
    case "retry-failed":
      return "Google save unconfirmed. Check Google Calendar or ask its owner. Retry here once you have access.";
    case "unconfirmed":
      return editing
        ? "Google save unconfirmed. Check Calendar or retry this edit with the same version."
        : "Google save unconfirmed. Retry this same event to check Google. Don’t create another copy.";
    case "rejected":
      return "Couldn’t publish to Google. Check calendar access and try again.";
    case "conflict":
      return editing
        ? "This event changed on another device. Your draft is still here. Copy any changes you want to keep, then reopen the event."
        : "An event with this ID already exists. Check the calendar before adding it again.";
    case "missing":
      return editing
        ? "The event or its calendar was removed. Your draft is still here."
        : unavailable;
    case "read-only":
      return editing
        ? "This event or its calendar is now read-only. Your draft is still here."
        : unavailable;
    case "invalid":
      return "The calendar rejected these details. Check the event dates and times.";
    case "unavailable":
      return "Couldn’t confirm the save. Try again.";
  }
}

function freezesSave(failure: EditorFailure | null) {
  return (
    failure === "review-google" ||
    failure === "conflict" ||
    failure === "missing" ||
    failure === "read-only"
  );
}

function canChangeGoogleSeries(original: typeof StoredEvent.Type) {
  const { event, overrides } = original.value;

  return overrides.length === 0 && event.rrule !== undefined && isRepeatPresetRule(event.rrule);
}

function removalAvailable(
  scope: EventRemovalScope,
  original: typeof StoredEvent.Type | null,
  recurrenceId: TimeValue | undefined,
  google: boolean,
) {
  if (original === null) return false;

  if (google && recurrenceId !== undefined)
    return scope === "occurrence" || (scope === "series" && canChangeGoogleSeries(original));

  return scope === "one-off"
    ? recurrenceId === undefined && isEditableEvent(original)
    : recurrenceId !== undefined && isEditableSeries(original);
}

const removalCopy = {
  "one-off": {
    action: "Delete event",
    title: "Delete this event?",
    confirm: "Delete this event",
    effect: "This event will be permanently deleted from Calendar.",
  },
  occurrence: {
    action: "Cancel this occurrence",
    title: "Cancel this occurrence?",
    confirm: "Cancel occurrence",
    effect: "Only this occurrence will be cancelled. The rest of the series will stay on Calendar.",
  },
  series: {
    action: "Delete entire series",
    title: "Delete this entire series?",
    confirm: "Delete every occurrence",
    effect:
      "Every past and future occurrence in this series will be permanently deleted from Calendar.",
  },
};

function removalError(failure: EditorFailure) {
  if (failure === "review-google" || failure === "retry-failed")
    return "Google deletion unconfirmed. Check Google Calendar or ask its owner before making another change.";

  if (failure === "unconfirmed")
    return "Google deletion unconfirmed. Refresh Calendar before trying again.";

  if (failure === "unavailable")
    return "Couldn’t confirm the removal. Your draft is still here. Check Calendar or try again.";

  if (failure === "invalid")
    return "The calendar couldn’t remove this event. Your draft is still here.";

  return saveError(failure, true);
}

/**
 * Let the dialog finish closing so the kit can restore focus to the marked editor control.
 * A removal closes this dialog and the editor together, in either order. Whichever releases the
 * page last can focus it, so both return focus to `afterRemovalId`.
 */
function removalConfirmation(
  h: Html.H<typeof Message.Type>,
  removal: NonNullable<typeof EditorModel.Type.removal>,
  original: typeof StoredEvent.Type,
  initial: EventDraft,
  zone: string,
  saving: boolean,
  google: boolean,
  destinationLost: boolean,
  afterRemovalId: string,
) {
  const { scope, open, failure } = removal;

  const warning = destinationLost
    ? uncertain(failure)
      ? removalError("retry-failed")
      : unavailable
    : failure === null
      ? null
      : removalError(failure);

  const copy =
    !google || scope !== "one-off"
      ? removalCopy[scope]
      : {
          title: "Delete from Google?",
          effect: "This also removes the event from the linked Google calendar.",
          confirm: "Delete from Google",
        };

  const date = Temporal.PlainDate.from(initial.startDate).toLocaleString(undefined, {
    dateStyle: "long",
  });

  const when = initial.allDay ? date : `${date}, ${initial.startTime} (${zone})`;
  const target = scope === "series" ? original.value.event.title : `${initial.title} · ${when}`;
  const { overrides } = original.value;

  const cancelled = overrides.filter(
    (entry) => entry.cancelled || entry.patch?.status === "cancelled",
  ).length;

  const changed = overrides.length - cancelled;

  return Dialog(h, {
    props: {
      open,
      id: h.id("event-removal-confirmation"),
      triggerId: saving
        ? afterRemovalId
        : h.id(
            destinationLost || freezesSave(failure)
              ? "close-event-editor"
              : `remove-event-${scope}`,
          ),
      disablePointerDismissal: true,
      forceRenderBackdrop: true,
    },
    onEmit: {
      RequestedOpen: () => undefined,
      RequestedClose: () => Message.ClosedRemovalConfirmation(),
      Settled: () => undefined,
    },
    view: (dialog) =>
      dialog.portal(h.div)?.children(
        dialog.backdrop(h.div.class("calendar-backdrop")),
        dialog.viewport(h.div.class("calendar-viewport")).children(
          dialog.popup(h.div.class("calendar-details event-removal-confirmation")).children(
            dialog.title(h.h2).children(copy.title),
            dialog
              .description(h.p)
              .children(
                target,
                h.br,
                google && scope !== "one-off" && "This changes Google Calendar. ",
                copy.effect,
                scope === "series" && [
                  h.br,
                  `Saved exceptions include ${changed} individual ${changed === 1 ? "edit" : "edits"} and ${cancelled} ${cancelled === 1 ? "cancellation" : "cancellations"}.`,
                ],
              ),
            warning !== null &&
              h.p.class("event-editor-error").attr("role", "alert").children(warning),
            h.div.class("editor-confirm-actions").children(
              dialog
                .initialFocus(dialog.close(h.button.class("calendar-action")))
                .disabled(saving)
                .children("Back to edit"),
              h.button
                .class("calendar-action event-editor-remove")
                .attr("type", "button")
                .on("click", Message.ConfirmedRemoval())
                .disabled(saving || destinationLost || freezesSave(failure))
                .children(saving ? "Removing…" : copy.confirm),
            ),
          ),
        ),
      ) ?? View.text(""),
  });
}

function eventField(
  h: Html.H<typeof Message.Type>,
  draft: EventDraft,
  field: typeof TextField.Type,
  label: string,
  type: "text" | "date" | "time",
) {
  return h.label.class("event-editor-field").children(
    label,
    h.input
      .attrs({
        type,
        required: field === "location" ? undefined : "",
        step: type === "time" ? "1" : undefined,
        dir: field === "location" ? "auto" : undefined,
      })
      .value(draft[field])
      .on("input", ({ value }) => Message.ChangedField({ field, value })),
  );
}

const isDate = Schema.is(DateString);

const isRepeatFrequency = Schema.is(RepeatFrequency);

function eventRepeatField(h: Html.H<typeof Message.Type>, draft: EventDraft, creating: boolean) {
  const date = isDate(draft.startDate) ? Temporal.PlainDate.from(draft.startDate) : undefined;
  const weekday = date?.toLocaleString("en-US", { weekday: "long" });
  const anniversary = date?.toLocaleString("en-US", { month: "long", day: "numeric" });

  return h.label.class("event-editor-field").children(
    "Repeat",
    h.select
      .value(draft.repeat ?? "")
      .on("change", ({ value }) => {
        if (value === "") return Message.ChangedRepeat({ repeat: null });

        if (isRepeatFrequency(value)) return Message.ChangedRepeat({ repeat: value });
      })
      .children(
        creating && h.option.attr("value", "").children("Does not repeat"),
        h.option.attr("value", "DAILY").children("Daily"),
        h.option.attr("value", "WEEKLY").children(weekday ? `Weekly on ${weekday}` : "Weekly"),
        h.option.attr("value", "MONTHLY").children(date ? `Monthly on day ${date.day}` : "Monthly"),
        h.option
          .attr("value", "YEARLY")
          .children(anniversary ? `Yearly on ${anniversary}` : "Yearly"),
      ),
  );
}

const isSeriesScope = Schema.is(SeriesEditScope);

function eventScopeField(
  h: Html.H<typeof Message.Type>,
  scope: SeriesEditScope | null,
  frozen: boolean,
  google: boolean,
  whole: boolean,
) {
  return h.label.class("event-editor-field").children(
    "Apply changes to",
    h.select
      .value(scope ?? "")
      .disabled(frozen)
      .on("change", ({ value }) =>
        isSeriesScope(value) ? Message.ChoseScope({ scope: value }) : undefined,
      )
      .children(
        h.option.attr("value", "").disabled(true).children("Choose which events to edit"),
        h.option.attr("value", "this").children("This event"),
        !google && h.option.attr("value", "following").children("This and following"),
        whole && h.option.attr("value", "all").children("All events"),
      ),
  );
}

function splitsSeries(first: TimeValue, selected: TimeValue) {
  return recurrenceKey(first) !== recurrenceKey(selected);
}

function scopeDescription(scope: SeriesEditScope, first: TimeValue, selected: TimeValue) {
  if (scope === "this") return "Only the selected occurrence will change.";

  const anchor = scope === "all" ? first : selected;

  const start = Temporal.PlainDate.from(anchor.value.slice(0, 10)).toLocaleString(undefined, {
    dateStyle: "long",
  });

  if (scope === "all")
    return `From the first occurrence on ${start}. Individual edits stay in place.`;

  const following = `From the originally scheduled occurrence on ${start} onward. Individual edits stay in place.`;

  return splitsSeries(first, selected)
    ? `${following} Earlier occurrences become read-only.`
    : following;
}

/** Keep an independent draft open while calendar views and details refetch. */
export const LocalEventEditorNoDeps = Html.component({
  name: "LocalEventEditor",
  props: EditorProps,
  model: EditorModel,
  message: Message,
  events: LocalEventEditorEvents,
  restore: false,
}).make({
  init: ($) => {
    const { initial, original } = $.props;

    const model = {
      uid: original?.value.event.uid ?? null,
      draft: initial,
      scope: null,
      seriesDrafts: {},
      saving: false,
      validation: null,
      failure: null,
      removal: null,
    };

    return original === null ? $.set(model).run(AllocateEventId.make({})) : model;
  },
  update: {
    AllocatedEventId: ($, { uid }) => $.evolve({ uid }),
    ChangedField: ($, { field, value }) =>
      $.model.saving || uncertain($.model.failure) || uncertain($.model.removal?.failure)
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, [field]: value }, validation: null }),
    ChangedCalendar: ($, { calendarId }) =>
      $.props.googleLinkId !== undefined ||
      $.props.original !== null ||
      $.model.failure === "conflict"
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, calendarId }, validation: null, failure: null }),
    ChangedRepeat: ($, { repeat }) =>
      uncertain($.model.failure) ||
      uncertain($.model.removal?.failure) ||
      ($.props.original !== null && $.model.scope !== "all" && $.model.scope !== "following") ||
      $.model.saving
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, repeat }, validation: null }),
    ChoseScope: ($, { scope }) => {
      const { original, recurrenceId, initial, zone } = $.props;
      const { scope: previous, draft, seriesDrafts, saving, failure } = $.model;

      if (
        original === null ||
        recurrenceId === undefined ||
        scope === previous ||
        uncertain(failure) ||
        uncertain($.model.removal?.failure) ||
        ($.props.googleLinkId !== undefined &&
          (scope === "following" || (scope === "all" && !canChangeGoogleSeries(original)))) ||
        saving ||
        freezesSave(failure)
      ) {
        return $.model;
      }

      const next =
        seriesDrafts[scope] ??
        (scope === "this"
          ? initial
          : seriesScheduleAnchor(original, recurrenceId, scope, zone)?.draft);

      if (next === undefined)
        return $.evolve({ validation: "This occurrence is no longer available for editing." });

      return $.evolve({
        scope,
        draft: next,
        seriesDrafts: previous === null ? seriesDrafts : { ...seriesDrafts, [previous]: draft },
        validation: null,
        failure: null,
      });
    },
    ToggledAllDay: ($, { allDay }) =>
      $.model.saving || uncertain($.model.failure) || uncertain($.model.removal?.failure)
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, allDay }, validation: null }),
    RequestedClose: ($) =>
      $.model.saving || $.model.removal?.open ? $.model : $.emit(LocalEventEditorEvents.Closed()),
    ChoseRemoval: ($, { scope }) =>
      $.model.saving ||
      $.model.removal?.open ||
      freezesSave($.model.failure) ||
      uncertain($.model.failure) ||
      (uncertain($.model.removal?.failure) && scope !== $.model.removal?.scope) ||
      !removalAvailable(
        scope,
        $.props.original,
        $.props.recurrenceId,
        $.props.googleLinkId !== undefined,
      )
        ? $.model
        : $.evolve({
            removal: {
              scope,
              open: true,
              failure: uncertain($.model.removal?.failure) ? $.model.removal.failure : null,
            },
          }),
    ClosedRemovalConfirmation: ($) => {
      const { removal, saving } = $.model;

      return saving || removal === null
        ? $.model
        : $.evolve({ removal: { ...removal, open: false } });
    },
    ConfirmedRemoval: ($) => {
      const { saving, removal, failure } = $.model;
      const { original, recurrenceId } = $.props;

      if (
        saving ||
        !removal?.open ||
        original === null ||
        freezesSave(failure) ||
        !removalAvailable(removal.scope, original, recurrenceId, $.props.googleLinkId !== undefined)
      )
        return $.model;

      if (
        $.props.googleLinkId !== undefined &&
        !$.props.calendars.some((calendar) =>
          matchesDestination(calendar, original.value.event.calendarId, $.props.googleLinkId),
        )
      )
        return $.model;

      const { scope } = removal;

      const {
        version,
        value: {
          event: { calendarId, uid },
          overrides,
        },
      } = original;

      const payload =
        scope === "one-off"
          ? { scope, version }
          : scope === "series"
            ? { scope, version, reviewedExceptionCount: overrides.length }
            : recurrenceId === undefined
              ? undefined
              : { scope, version, recurrenceId };

      if (payload === undefined) return $.model;

      return $.evolve({
        saving: true,
        removal: { ...removal, failure: uncertain(removal.failure) ? removal.failure : null },
      }).run(
        RemoveLocalEvent.make({ calendarId, uid, payload, ...destination($.props) }).pipe(
          Command.match({
            onSuccess: () => Message.SucceededSave(),
            onFailure: (error) => Message.FailedRemoval({ error }),
          }),
        ),
      );
    },
    FailedRemoval: ($, { error }) => {
      const { removal } = $.model;

      if (removal === null) return $.model;

      const failure = afterFailure(removal.failure, error);

      return $.evolve({
        saving: false,
        removal: { ...removal, failure },
        failure: freezesSave(failure) ? failure : $.model.failure,
      });
    },
    SubmittedEvent: ($) => {
      const { draft, scope, saving, uid, failure } = $.model;
      const { calendars, original, recurrenceId, initial, zone } = $.props;

      if (
        saving ||
        $.model.removal?.open ||
        uncertain($.model.removal?.failure) ||
        uid === null ||
        freezesSave(failure)
      )
        return $.model;

      if (
        !calendars.some((calendar) =>
          matchesDestination(calendar, draft.calendarId, $.props.googleLinkId),
        )
      ) {
        return $.evolve({ validation: unavailable });
      }

      if (original !== null && recurrenceId !== undefined) {
        if (scope === null) return $.evolve({ validation: "Choose which events to edit." });

        if ($.props.googleLinkId !== undefined) {
          if (scope === "following" || (scope === "all" && !canChangeGoogleSeries(original)))
            return $.model;

          const anchor =
            scope === "this"
              ? initial
              : seriesScheduleAnchor(original, recurrenceId, scope, zone)?.draft;

          if (anchor === undefined)
            return $.evolve({ validation: "This occurrence is no longer available for editing." });

          const event = buildEvent(draft, uid, undefined, anchor, zone);

          if (Result.isFailure(event)) return $.evolve({ validation: event.failure });

          if (!uncertain(failure)) {
            const before = buildEvent(anchor, uid, undefined, anchor, zone);

            if (Result.isSuccess(before) && sameEvent(event.success, before.success))
              return $.evolve({ validation: "Change an event detail before saving." });
          }

          const googleTarget: typeof GoogleTarget.Type =
            scope === "this"
              ? { scope: "this", recurrenceId: googleSlot(recurrenceId) }
              : { scope: "series" };

          return $.evolve({
            saving: true,
            validation: null,
            failure: uncertain(failure) ? failure : null,
          }).run(
            SaveLocalEvent.make({
              ...destination($.props),
              googleTarget,
              event: event.success,
              version: original.version,
            }).pipe(
              Command.match({
                onSuccess: () => Message.SucceededSave(),
                onFailure: (error) => Message.FailedSave({ error }),
              }),
            ),
          );
        }

        return $.evolve({ saving: true, validation: null, failure: null }).run(
          SaveRepeatingEvent.make({
            uid,
            version: original.version,
            recurrenceId,
            scope,
            draft,
            timeZone: zone,
          }).pipe(
            Command.match({
              onSuccess: () => Message.SucceededSave(),
              onFailure: (error) =>
                Predicate.isString(error)
                  ? Message.FailedSave({ error })
                  : Message.RejectedSeriesEdit(error),
            }),
          ),
        );
      }

      const event = buildEvent(draft, uid, original?.value.event, initial, zone);

      if (Result.isFailure(event))
        return $.evolve({
          validation: event.failure,
          failure: uncertain(failure) ? failure : null,
        });

      return $.evolve({
        saving: true,
        validation: null,
        failure: uncertain(failure) ? failure : null,
      }).run(
        SaveLocalEvent.make({
          ...destination($.props),
          event: event.success,
          version: original?.version ?? null,
        }).pipe(
          Command.match({
            onSuccess: () => Message.SucceededSave(),
            onFailure: (error) => Message.FailedSave({ error }),
          }),
        ),
      );
    },
    SucceededSave: ($) => $.emit(LocalEventEditorEvents.Closed()),
    FailedSave: ($, { error }) => {
      const failure = afterFailure($.model.failure, error);
      const next = $.evolve({ saving: false, failure });

      return uncertain(failure) && !freezesSave(failure)
        ? next.run(
            HtmlCommand.focus(SaveAppointment, () => Component.noop, { preventScroll: true }),
            HtmlCommand.scrollIntoView(SaveAppointment, () => Component.noop, { block: "nearest" }),
          )
        : next;
    },
    RejectedSeriesEdit: ($, { message }) => $.evolve({ saving: false, validation: message }),
  },
  view: (h, { draft, scope, uid, saving, validation, failure, removal }) => {
    const { calendars, original, recurrenceId, triggerId, zone, initial, addTriggerId } = h.props;

    const seriesTarget = original !== null && recurrenceId !== undefined;

    const focusAnchor =
      saving && seriesTarget && scope !== null && scope !== "this"
        ? (seriesScheduleAnchor(original, recurrenceId, scope, zone)?.draft ?? initial)
        : initial;

    const replacesTrigger =
      (seriesTarget &&
        scope === "following" &&
        splitsSeries(original.value.event.start, recurrenceId)) ||
      draft.repeat !== focusAnchor.repeat ||
      !sameTiming(draft, focusAnchor);

    const editing = original !== null;

    const localCalendars = calendars.filter((calendar) =>
      isLocalEditCalendar(calendar, calendar.value.id),
    );

    const google = h.props.googleLinkId !== undefined;

    const calendar = calendars.find((candidate) =>
      matchesDestination(candidate, draft.calendarId, h.props.googleLinkId),
    );

    const removalOptions =
      calendar === undefined
        ? []
        : EventRemovalScope.literals.filter((option) =>
            removalAvailable(option, original, recurrenceId, google),
          );

    const choosingScope = recurrenceId !== undefined && scope === null;
    const confirmingRemoval = removal?.open === true;
    const removalFocusId = h.id("event-removal-confirmation");
    const destinationLost = google && calendar === undefined;
    const focusEditorClose = removal !== null && (destinationLost || freezesSave(removal.failure));
    const uncertainRemoval = uncertain(removal?.failure) ? removal.failure : null;
    const fieldsLocked = saving || uncertain(failure) || uncertainRemoval !== null;

    const saveNotice =
      destinationLost && uncertain(failure)
        ? "Google save unconfirmed. This calendar link changed. You can’t retry this draft. Check Google Calendar before making another change."
        : failure === null
          ? null
          : saveError(failure, editing);

    const notice =
      uncertainRemoval !== null
        ? removalError(destinationLost ? "retry-failed" : uncertainRemoval)
        : (validation ?? saveNotice ?? (calendar === undefined ? unavailable : null));

    return Drawer(h, {
      props: {
        open: true,
        triggerId:
          saving && (replacesTrigger || confirmingRemoval)
            ? (addTriggerId ?? triggerId)
            : triggerId,
        virtualKeyboard: true,
        disablePointerDismissal: true,
      },
      onEmit: {
        RequestedOpen: () => undefined,
        RequestedClose: ({ reason }) =>
          reason === "close-press" || reason === "escape-key"
            ? Message.RequestedClose()
            : undefined,
        Snapped: () => undefined,
        Settled: () => undefined,
      },
      view: (drawer) =>
        drawer.portal(h.div)?.children(
          drawer.backdrop(h.div.class("calendar-backdrop event-editor-backdrop")),
          drawer.viewport(h.div.class("calendar-viewport event-editor-viewport")).children(
            drawer.popup(h.div.class("calendar-details event-editor")).children(
              drawer.title(h.h2).children(editing ? "Edit event" : "Add event"),
              drawer.content(h.div).children(
                h.form
                  .attr("novalidate", "")
                  .on("submit", Message.SubmittedEvent())
                  .children(
                    h.fieldset.disabled(fieldsLocked).children(
                      editing || google
                        ? h.p
                            .class("event-editor-context")
                            .children(
                              google ? "Google Calendar · " : "",
                              calendar?.value.name ?? draft.calendarId,
                              google && calendar?.google && " · " + calendar.google.calendarId,
                            )
                        : h.label.class("event-editor-field").children(
                            "Calendar",
                            h.select
                              .value(draft.calendarId)
                              .on("change", ({ value }) =>
                                Message.ChangedCalendar({ calendarId: value }),
                              )
                              .children(
                                calendar === undefined &&
                                  h.option
                                    .attr("value", draft.calendarId)
                                    .children("Calendar unavailable"),
                                localCalendars.map(({ value }) =>
                                  h.option
                                    .key(value.id)
                                    .attr("value", value.id)
                                    .children(value.name),
                                ),
                              ),
                          ),
                      recurrenceId !== undefined &&
                        eventScopeField(
                          h,
                          scope,
                          fieldsLocked || freezesSave(failure),
                          google,
                          !google || (original !== null && canChangeGoogleSeries(original)),
                        ),
                      google &&
                        recurrenceId !== undefined &&
                        original !== null &&
                        !canChangeGoogleSeries(original) &&
                        h.p
                          .class("event-editor-context")
                          .children(
                            "Only this event can change here. Review the full schedule and any exceptions in Google Calendar.",
                          ),
                      original !== null &&
                        recurrenceId !== undefined &&
                        scope !== null &&
                        h.p
                          .class("event-editor-context")
                          .children(
                            scopeDescription(scope, original.value.event.start, recurrenceId),
                          ),
                      !choosingScope && [
                        eventField(h, draft, "title", "Title", "text"),
                        h.label.class("event-editor-checkbox").children(
                          h.input
                            .attr("type", "checkbox")
                            .checked(draft.allDay)
                            .on("change", ({ checked }) =>
                              Message.ToggledAllDay({ allDay: checked }),
                            ),
                          "All day",
                        ),
                        !draft.allDay &&
                          h.p.class("event-editor-context").children(`Time zone: ${zone}`),
                        h.div
                          .class("event-editor-dates")
                          .children(
                            eventField(h, draft, "startDate", "Start date", "date"),
                            !draft.allDay &&
                              eventField(h, draft, "startTime", "Start time", "time"),
                            eventField(
                              h,
                              draft,
                              "endDate",
                              draft.allDay ? "Last day" : "End date",
                              "date",
                            ),
                            !draft.allDay && eventField(h, draft, "endTime", "End time", "time"),
                          ),
                        (!editing || scope === "following" || scope === "all") &&
                          eventRepeatField(h, draft, !editing),
                        eventField(h, draft, "location", "Location", "text"),
                        h.label.class("event-editor-field").children(
                          "Notes",
                          h.textarea
                            .attrs({ dir: "auto", rows: "3" })
                            .value(draft.description)
                            .on("input", ({ value }) =>
                              Message.ChangedField({ field: "description", value }),
                            ),
                        ),
                      ],
                    ),
                    !confirmingRemoval &&
                      notice !== null &&
                      h.p.class("event-editor-error").attr("role", "alert").children(notice),
                    h.div.class("editor-action-groups").children(
                      removalOptions.length > 0 &&
                        h.div.class("editor-destructive-actions").children(
                          removalOptions.map((option) =>
                            h.button
                              .class("calendar-action event-editor-remove")
                              .attrs({
                                id: h.id(`remove-event-${option}`),
                                type: "button",
                                "aria-haspopup": "dialog",
                                "data-final-focus":
                                  removal?.scope === option && !focusEditorClose
                                    ? removalFocusId
                                    : undefined,
                              })
                              .disabled(
                                saving ||
                                  freezesSave(failure) ||
                                  uncertain(failure) ||
                                  (uncertainRemoval !== null && removal?.scope !== option),
                              )
                              .on("click", Message.ChoseRemoval({ scope: option }))
                              .children(
                                google && option === "one-off"
                                  ? "Delete from Google"
                                  : removalCopy[option].action,
                              ),
                          ),
                        ),
                      h.div.class("editor-action-pair").children(
                        drawer
                          .close(h.button.class("calendar-action"))
                          .attrs({
                            id: h.id("close-event-editor"),
                            "data-final-focus": focusEditorClose ? removalFocusId : undefined,
                          })
                          .disabled(saving)
                          .children("Cancel"),
                        h.button
                          .ref(SaveAppointment)
                          .class("calendar-action event-editor-save")
                          .attr("type", "submit")
                          .disabled(
                            saving ||
                              uncertainRemoval !== null ||
                              choosingScope ||
                              uid === null ||
                              calendar === undefined ||
                              freezesSave(failure),
                          )
                          .children(
                            saving && !confirmingRemoval
                              ? "Saving…"
                              : uncertain(failure)
                                ? "Retry Google save"
                                : google
                                  ? "Save to Google"
                                  : "Save event",
                          ),
                      ),
                    ),
                  ),
              ),
              removal !== null &&
                original !== null &&
                removalConfirmation(
                  h,
                  removal,
                  original,
                  initial,
                  zone,
                  saving,
                  google,
                  destinationLost,
                  addTriggerId ?? triggerId,
                ),
            ),
          ),
        ) ?? View.text(""),
    });
  },
});
