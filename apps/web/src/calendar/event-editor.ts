import { GetStoredEvent, ListCalendars, ListEventOccurrences } from "#queries/calendar";
import { DateString, Event, Occurrence } from "@fridgedoor/calendar/model";
import { Id, StoredCalendar, Version } from "@fridgedoor/domain/calendar";
import { Effect, Predicate, Result, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, UiSchema, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { Button, Drawer } from "effect/ui/kit";
import { Api } from "../services/api.ts";
import {
  allocateAppEventUid,
  buildEvent,
  EventDraft,
  eventEditorZone,
  existingEventDraft,
  isAppEventUid,
  isEditableEvent,
  isEligibleForLocalEditor,
  isRepeatPresetRule,
  matchesEditableOccurrence,
  OpenEventEditor,
  RepeatFrequency,
} from "./event-draft.ts";
import "./event-editor.css";

export const EventEditorEvents = UiSchema.TaggedEnum({ ClickedEditEvent: OpenEventEditor.fields });

/** Use the authoritative master and exceptions to decide whether this occurrence can be edited. */
export const EditLocalEventAction = Html.component({
  name: "EditLocalEventAction",
  props: Schema.Struct({
    occurrence: Occurrence,
    timeZone: Schema.String,
    triggerId: Schema.String,
  }),
  model: Schema.Null,
  message: EventEditorEvents,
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
  },
}).make({
  init: () => null,
  update: { ClickedEditEvent: ($, event) => $.emit(event) },
  view: (h) => {
    const { occurrence, timeZone, triggerId } = h.props;
    const { stored } = h.queries;

    if (!AsyncResult.isSuccess(stored) || !matchesEditableOccurrence(stored.value, occurrence)) {
      return h.span();
    }

    const original = stored.value;
    const zone = eventEditorZone(original.value.event, timeZone);
    const initial = existingEventDraft(original, zone);

    return Button(h, {
      props: { disabled: stored.waiting, focusableWhenDisabled: true },
      onPress: EventEditorEvents.ClickedEditEvent({ initial, original, zone, triggerId }),
    })
      .class("calendar-action")
      .attr("aria-haspopup", "dialog")
      .children("Edit event");
  },
});

const WriteError = Schema.Literals(["conflict", "missing", "read-only", "invalid", "unavailable"]);

const isWriteError = Schema.is(WriteError);

function writeError(error: { readonly _tag: string }): typeof WriteError.Type {
  if (Predicate.isTagged(error, "Conflict")) return "conflict";

  if (Predicate.isTagged(error, "NotFound")) return "missing";

  if (Predicate.isTagged(error, "ReadOnlyCalendar")) return "read-only";

  if (Predicate.isTagged(error, "InvalidCalendarRequest")) return "invalid";

  return "unavailable";
}

const SaveLocalEventArgs = Schema.Struct({ event: Event, version: Schema.NullOr(Version) });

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
    Effect.map(Api, (api) =>
      Effect.fnUntraced(
        function* ({ event, version }: typeof SaveLocalEventArgs.Type) {
          const { calendarId, uid } = event;

          if (!isEligibleForLocalEditor(event)) return yield* Effect.fail("read-only" as const);

          if (
            event.rrule !== undefined &&
            (version !== null || !isAppEventUid(uid) || !isRepeatPresetRule(event.rrule))
          ) {
            return yield* Effect.fail("read-only" as const);
          }

          const calendar = yield* api.calendars.get({ params: { calendarId } });

          if (calendar.source !== "local" || calendar.value.id !== calendarId) {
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

const TextField = Schema.Literals(["title", "startDate", "startTime", "endDate", "endTime"]);

const Message = UiSchema.TaggedEnum({
  AllocatedEventId: { uid: Id },
  ChangedField: { field: TextField, value: Schema.String },
  ChangedCalendar: { calendarId: Id },
  ChangedRepeat: { repeat: EventDraft.fields.repeat },
  ToggledAllDay: { allDay: Schema.Boolean },
  RequestedClose: {},
  SubmittedEvent: {},
  SucceededSave: {},
  FailedSave: { error: WriteError },
});

const AllocateEventId = Command.make("calendar/AllocateEventId", {}, () =>
  Effect.sync(() => Message.AllocatedEventId({ uid: allocateAppEventUid() })),
);

export const LocalEventEditorEvents = UiSchema.TaggedEnum({ Closed: {} });

const EditorProps = Schema.Struct({
  ...OpenEventEditor.fields,
  addTriggerId: Schema.optionalKey(Schema.String),
  calendars: Schema.Array(StoredCalendar),
});

const EditorModel = Schema.Struct({
  uid: Schema.NullOr(Id),
  draft: EventDraft,
  saving: Schema.Boolean,
  validation: Schema.NullOr(Schema.String),
  failure: Schema.NullOr(WriteError),
});

const unavailable = "This calendar is no longer available for editing.";

function saveError(failure: typeof WriteError.Type, editing: boolean) {
  switch (failure) {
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

function freezesSave(failure: typeof WriteError.Type | null) {
  return failure === "conflict" || failure === "missing" || failure === "read-only";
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
      .attrs({ type, required: "", step: type === "time" ? "1" : undefined })
      .value(draft[field])
      .on("input", ({ value }) => Message.ChangedField({ field, value })),
  );
}

const isDate = Schema.is(DateString);

const isRepeatFrequency = Schema.is(RepeatFrequency);

function eventRepeatField(h: Html.H<typeof Message.Type>, draft: EventDraft) {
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
        h.option.attr("value", "").children("Does not repeat"),
        h.option.attr("value", "DAILY").children("Daily"),
        h.option.attr("value", "WEEKLY").children(weekday ? `Weekly on ${weekday}` : "Weekly"),
        h.option.attr("value", "MONTHLY").children(date ? `Monthly on day ${date.day}` : "Monthly"),
        h.option
          .attr("value", "YEARLY")
          .children(anniversary ? `Yearly on ${anniversary}` : "Yearly"),
      ),
  );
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
      saving: false,
      validation: null,
      failure: null,
    };

    return original === null ? $.set(model).run(AllocateEventId.make({})) : model;
  },
  update: {
    AllocatedEventId: ($, { uid }) => $.evolve({ uid }),
    ChangedField: ($, { field, value }) =>
      $.evolve({ draft: { ...$.model.draft, [field]: value }, validation: null }),
    ChangedCalendar: ($, { calendarId }) =>
      $.props.original !== null || $.model.failure === "conflict"
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, calendarId }, validation: null, failure: null }),
    ChangedRepeat: ($, { repeat }) =>
      $.props.original !== null || $.model.saving
        ? $.model
        : $.evolve({ draft: { ...$.model.draft, repeat }, validation: null }),
    ToggledAllDay: ($, { allDay }) =>
      $.evolve({ draft: { ...$.model.draft, allDay }, validation: null }),
    RequestedClose: ($) => ($.model.saving ? $.model : $.emit(LocalEventEditorEvents.Closed())),
    SubmittedEvent: ($) => {
      const { draft, saving, uid, failure } = $.model;
      const { calendars, original, initial, zone } = $.props;

      if (saving || uid === null || freezesSave(failure)) return $.model;

      if (
        !calendars.some(({ value, source }) => source === "local" && value.id === draft.calendarId)
      ) {
        return $.evolve({ validation: unavailable });
      }

      const event = buildEvent(draft, uid, original?.value.event, initial, zone);

      if (Result.isFailure(event)) return $.evolve({ validation: event.failure, failure: null });

      return $.evolve({ saving: true, validation: null, failure: null }).run(
        SaveLocalEvent.make({ event: event.success, version: original?.version ?? null }).pipe(
          Command.match({
            onSuccess: () => Message.SucceededSave(),
            onFailure: (error) => Message.FailedSave({ error }),
          }),
        ),
      );
    },
    SucceededSave: ($) => $.emit(LocalEventEditorEvents.Closed()),
    FailedSave: ($, { error }) => $.evolve({ saving: false, failure: error }),
  },
  view: (h, { draft, uid, saving, validation, failure }) => {
    const { calendars, original, triggerId, zone, initial, addTriggerId } = h.props;

    const timingChanged =
      draft.allDay !== initial.allDay ||
      draft.startDate !== initial.startDate ||
      draft.endDate !== initial.endDate ||
      draft.startTime !== initial.startTime ||
      draft.endTime !== initial.endTime;

    const editing = original !== null;
    const localCalendars = calendars.filter(({ source }) => source === "local");
    const calendar = localCalendars.find(({ value }) => value.id === draft.calendarId);

    const notice =
      validation ??
      (failure === null
        ? calendar === undefined
          ? unavailable
          : null
        : saveError(failure, editing));

    return Drawer(h, {
      props: {
        open: true,
        triggerId: saving && timingChanged ? (addTriggerId ?? triggerId) : triggerId,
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
                    h.fieldset.disabled(saving).children(
                      editing
                        ? h.p
                            .class("event-editor-context")
                            .children(calendar?.value.name ?? draft.calendarId)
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
                          !draft.allDay && eventField(h, draft, "startTime", "Start time", "time"),
                          eventField(
                            h,
                            draft,
                            "endDate",
                            draft.allDay ? "Last day" : "End date",
                            "date",
                          ),
                          !draft.allDay && eventField(h, draft, "endTime", "End time", "time"),
                        ),
                      !editing && eventRepeatField(h, draft),
                    ),
                    notice !== null &&
                      h.p.class("event-editor-error").attr("role", "alert").children(notice),
                    h.div.class("event-editor-actions").children(
                      drawer
                        .close(h.button.class("calendar-action"))
                        .disabled(saving)
                        .children("Cancel"),
                      h.button
                        .class("calendar-action event-editor-save")
                        .attr("type", "submit")
                        .disabled(
                          saving || uid === null || calendar === undefined || freezesSave(failure),
                        )
                        .children(saving ? "Saving…" : "Save event"),
                    ),
                  ),
              ),
            ),
          ),
        ) ?? View.text(""),
    });
  },
});
