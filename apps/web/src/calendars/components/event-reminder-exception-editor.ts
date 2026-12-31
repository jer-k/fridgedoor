import { Button } from "#components/ui/button";
import { shownReadValue } from "#domain/api/read-outage";
import { GetEventReminderException } from "#reminders/queries/get-event-reminder-exception";
import { ListReminders } from "#reminders/queries/list-reminders";
import type { Occurrence } from "@fridgedoor/calendar/model";
import { EventReminderException } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Predicate, Schema, Stream } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Subscription, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ReminderSwitch } from "#reminders/components/reminder-settings";
import { CalendarApi } from "#api/services/api";
import { HouseholdChanges } from "#household-changes/services/household-changes";

const Message = UiSchema.TaggedEnum({
  ChangedException: { checked: Schema.Boolean },
  RefreshedException: {},
  RetriedException: {},
  FinishedSave: {
    saved: Schema.NullOr(EventReminderException),
    issue: Schema.NullOr(Schema.Literals(["conflict", "unavailable", "unconfirmed"])),
  },
});

const RefreshException = Command.make(
  "calendar/RefreshEventReminderException",
  { args: GetEventReminderException.args.fields },
  (params) => GetEventReminderException.invalidate(params),
);

export class SaveException extends Command.Service<SaveException>()(
  "calendar/SaveEventReminderException",
  {
    args: { params: GetEventReminderException.args, payload: EventReminderException },
    success: Message.cases.FinishedSave,
    invalidates: ({ params }) => [GetEventReminderException.entry(params), ListReminders],
    writes: ({ saved }, { params }) =>
      saved === null ? [] : [GetEventReminderException.set(params, saved)],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => (request) =>
        api.events.setReminderException(request).pipe(
          Effect.timeout("5 seconds"),
          Effect.match({
            onSuccess: (saved) => Message.FinishedSave({ saved, issue: null }),
            onFailure: (error) =>
              Message.FinishedSave({
                saved: null,
                issue: Predicate.isTagged(error, "Conflict")
                  ? "conflict"
                  : Predicate.isTagged(error, "InvalidCalendarRequest") ||
                      Predicate.isTagged(error, "NotFound")
                    ? "unavailable"
                    : "unconfirmed",
              }),
          }),
        ),
    ),
  );
}

const issues = {
  conflict: "This event or its reminder setting changed. Review the latest setting and try again.",
  unavailable: "This reminder setting is unavailable for this event.",
  unconfirmed: "Couldn’t confirm the reminder setting.",
} as const;

export const EventReminderExceptionEditorNoDeps = Html.component({
  name: "EventReminderExceptionEditor",
  props: Schema.Struct({
    params: GetEventReminderException.args,
    suspended: Schema.Boolean,
    cancelled: Schema.Boolean,
  }),
  model: Schema.Struct({
    pending: Schema.Boolean,
    request: Schema.NullOr(EventReminderException),
    issue: Message.cases.FinishedSave.fields.issue,
  }),
  message: Message,
  restore: false,
  queries: {
    exception: { query: GetEventReminderException, args: ({ props }) => props.params },
  },
}).make({
  init: () => ({ pending: false, request: null, issue: null }),
  subscriptions: () => [
    Subscription.make(
      "event-reminder-exception-changes",
      Stream.unwrap(HouseholdChanges).pipe(Stream.as(Message.RefreshedException())),
    ),
  ],
  update: {
    ChangedException: ($, { checked }) => {
      const current = $.queries.exception;

      if (
        $.props.suspended ||
        $.model.pending ||
        $.model.request !== null ||
        !AsyncResult.isSuccess(current) ||
        current.waiting ||
        (checked && $.props.cancelled)
      )
        return $.model;

      const payload = { ...current.value, allowed: checked };

      return $.evolve({ pending: true, request: payload, issue: null }).run(
        SaveException.make({ params: $.props.params, payload }),
      );
    },
    RetriedException: ($) => {
      const payload = $.model.request;

      return payload === null || $.model.pending || $.props.suspended
        ? $.model
        : $.evolve({ pending: true }).run(SaveException.make({ params: $.props.params, payload }));
    },
    RefreshedException: ($) => $.run(RefreshException.make($.props.params).pipe(Command.asNoop)),
    FinishedSave: ($, { issue }) =>
      $.evolve({
        pending: false,
        request: issue === "unconfirmed" ? $.model.request : null,
        issue,
      }),
  },
  view: (h, { pending, request, issue }) => {
    const result = h.queries.exception;
    const saved = AsyncResult.isSuccess(result) ? result.value : null;
    const allowed = request?.allowed ?? shownReadValue(result)?.allowed ?? false;

    return h.div
      .class("event-reminder-exception")
      .attrs({
        "data-prevent-idle": pending || request !== null ? "" : undefined,
      })
      .children(
        ReminderSwitch(
          h,
          "Show during quiet hours",
          allowed,
          h.props.suspended ||
            saved === null ||
            pending ||
            request !== null ||
            (h.props.cancelled && !allowed),
          (checked) => Message.ChangedException({ checked }),
        ),
        h.p("Applies to all occurrences of this event."),
        pending && h.p.attr("role", "status").children("Saving reminder setting…"),
        !pending && issue !== null && h.p.attr("role", "alert").children(issues[issue]),
        !pending &&
          request !== null &&
          h.div.class("event-travel-actions").children(
            Button(h, {
              label: "Retry reminder setting",
              disabled: h.props.suspended,
              onPress: Message.RetriedException(),
            }),
          ),
        AsyncResult.isFailure(result) &&
          h.div.class("event-travel-actions").children(
            h.p.attr("role", "alert").children("Couldn’t load the reminder setting."),
            Button(h, {
              label: "Reload reminder setting",
              onPress: Message.RefreshedException(),
            }),
          ),
      );
  },
});

export const eventReminderExceptionEditorLayer = Layer.mergeAll(
  GetEventReminderException.layer,
  SaveException.layer,
).pipe(Layer.provide(CalendarApi.layer), Layer.merge(HouseholdChanges.layer));

export function eventReminderExceptionEditor<M>(
  h: Html.H<M>,
  occurrence: Occurrence | undefined,
  suspended: boolean,
) {
  if (occurrence === undefined || !("startInstant" in occurrence)) return undefined;

  const {
    event: { calendarId, status },
    uid,
  } = occurrence;

  return EventReminderExceptionEditorNoDeps(h, {
    key: JSON.stringify([calendarId, uid]),
    props: { params: { calendarId, uid }, suspended, cancelled: status === "cancelled" },
  });
}
