import { readWaiting } from "#queries/retry-failed-read";
import {
  GetDeparturePreparation,
  ListDeparturePreparation,
  ListPreparationChoices,
} from "#queries/departure-preparation";
import { GetStoredEvent, ListEventOccurrences } from "#queries/calendar";
import { GetEventTravel, ListDepartures } from "#queries/travel";
import type { Occurrence } from "@fridgedoor/calendar/model";
import { EventTravel, TravelMinutes, maxTravelMinutes } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Renderer, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { CalendarApi, DeparturePreparationApi } from "../services/api.ts";
import { eventReminderExceptionEditor } from "./event-reminder-exception-editor.ts";
import "./event-travel-editor.css";

const Draft = Schema.Struct({ text: Schema.String, base: EventTravel });

const Issue = Schema.Literals(["conflict", "unavailable", "unconfirmed"]);

const Message = UiSchema.TaggedEnum({
  ChangedMinutes: { text: Schema.String },
  SubmittedTravel: {},
  ClearedTravel: {},
  ClickedRetryLoad: {},
  FinishedRetryRead: {},
  ClickedRetrySave: {},
  ClickedUseLatest: {},
  FinishedSave: { issue: Schema.NullOr(Issue) },
});

const MinutesInput = Renderer.ref<HTMLInputElement>("TravelMinutesInput");

const focusMinutes = HtmlCommand.Focus.make({
  ref: MinutesInput,
  options: { preventScroll: true },
}).pipe(Command.asNoop);

export class RefreshEventTravel extends Command.Service<RefreshEventTravel>()(
  "calendar/RefreshEventTravel",
  {
    args: GetEventTravel.args.fields,
    invalidates: (params) => [GetEventTravel.entry(params)],
  },
) {
  static readonly layer = this.toLayer(() => Effect.void);
}

export class SaveEventTravel extends Command.Service<SaveEventTravel>()(
  "calendar/SaveEventTravel",
  {
    args: { params: GetEventTravel.args, payload: EventTravel },
    success: Message,
    invalidates: ({ params }) => [
      GetEventTravel.entry(params),
      GetStoredEvent.entry(params),
      ListEventOccurrences,
      ListDepartures,
      GetDeparturePreparation.entry(params),
      ListPreparationChoices,
      ListDeparturePreparation,
    ],
  },
) {
  static readonly layer = this.toLayer(
    Effect.map(
      CalendarApi,
      (api) => (request) =>
        api.events.setTravel(request).pipe(
          Effect.timeout("6 seconds"),
          Effect.match({
            onSuccess: () => Message.FinishedSave({ issue: null }),
            onFailure: (error) => {
              if (Predicate.isTagged(error, "Conflict"))
                return Message.FinishedSave({ issue: "conflict" });

              if (
                Predicate.isTagged(error, "NotFound") ||
                Predicate.isTagged(error, "InvalidCalendarRequest")
              )
                return Message.FinishedSave({ issue: "unavailable" });

              return Message.FinishedSave({ issue: "unconfirmed" });
            },
          }),
        ),
    ),
  );
}

const isTravelMinutes = Schema.is(TravelMinutes);

function readMinutes(text: string) {
  const value = Number(text.trim());

  return /^\d+$/u.test(text.trim()) && isTravelMinutes(value) ? value : null;
}

function sameVersion(left: typeof EventTravel.Type, right: typeof EventTravel.Type) {
  return left.version === right.version && left.eventVersion === right.eventVersion;
}

const save = (params: typeof GetEventTravel.args.Type, payload: typeof EventTravel.Type) =>
  SaveEventTravel.make({ params, payload }).pipe(Command.afterRefetch("3 seconds"));

export const EventTravelEditorNoDeps = Html.component({
  name: "EventTravelEditor",
  props: Schema.Struct({ params: GetEventTravel.args, suspended: Schema.Boolean }),
  model: Schema.Struct({
    draft: Schema.NullOr(Draft),
    submitted: Schema.NullOr(EventTravel),
    saving: Schema.Boolean,
    retrying: Schema.Boolean,
    issue: Schema.NullOr(Issue),
    saved: Schema.Boolean,
  }),
  message: Message,
  restore: false,
  queries: {
    travel: { query: GetEventTravel, args: ({ props }) => props.params },
    preparation: { query: GetDeparturePreparation, args: ({ props }) => props.params },
  },
}).make({
  init: () => ({
    draft: null,
    submitted: null,
    saving: false,
    retrying: false,
    issue: null,
    saved: false,
  }),
  update: {
    ChangedMinutes: ($, { text }) => {
      const { draft, submitted, issue } = $.model;
      const travel = $.queries.travel;

      if (
        $.props.suspended ||
        submitted !== null ||
        issue !== null ||
        !AsyncResult.isSuccess(travel)
      )
        return $.model;

      const base = draft?.base ?? travel.value;

      if (!sameVersion(base, travel.value)) return $.model;

      return $.evolve({ draft: { text, base }, saved: false });
    },
    SubmittedTravel: ($) => {
      const { draft, submitted, issue } = $.model;
      const travel = $.queries.travel;

      if (
        $.props.suspended ||
        draft === null ||
        submitted !== null ||
        issue !== null ||
        !AsyncResult.isSuccess(travel) ||
        travel.waiting ||
        !sameVersion(draft.base, travel.value)
      )
        return $.model;

      const travelMinutes = readMinutes(draft.text);

      if (travelMinutes === null || travelMinutes === travel.value.travelMinutes) return $.model;

      const payload = { ...draft.base, travelMinutes };

      return $.evolve({ submitted: payload, saving: true }).run(save($.props.params, payload));
    },
    ClearedTravel: ($) => {
      const { draft, submitted, issue } = $.model;
      const travel = $.queries.travel;

      if (
        $.props.suspended ||
        submitted !== null ||
        issue !== null ||
        !AsyncResult.isSuccess(travel) ||
        travel.waiting ||
        travel.value.travelMinutes === null ||
        (draft !== null && !sameVersion(draft.base, travel.value))
      )
        return $.model;

      const payload = { ...travel.value, travelMinutes: null };

      return $.evolve({ submitted: payload, saving: true, saved: false }).run(
        save($.props.params, payload),
      );
    },
    ClickedRetryLoad: ($) =>
      $.model.retrying
        ? $.model
        : $.evolve({ retrying: true }).run(
            RefreshEventTravel.make($.props.params).pipe(
              Command.as(Message.FinishedRetryRead()),
              Command.afterRefetch("30 seconds"),
            ),
          ),
    FinishedRetryRead: ($) => $.evolve({ retrying: false }),
    ClickedRetrySave: ($) => {
      const { saving, submitted, issue } = $.model;

      return $.props.suspended || saving || submitted === null || issue !== "unconfirmed"
        ? $.model
        : $.evolve({ saving: true, issue: null }).run(
            save($.props.params, submitted),
            focusMinutes,
          );
    },
    ClickedUseLatest: ($) => {
      const travel = $.queries.travel;

      if ($.props.suspended || $.model.saving || !AsyncResult.isSuccess(travel) || travel.waiting)
        return $.model;

      const draft = $.model.draft;

      return $.evolve({
        draft: draft === null ? null : { ...draft, base: travel.value },
        submitted: null,
        issue: null,
      }).run(focusMinutes);
    },
    FinishedSave: ($, { issue }) =>
      $.evolve({
        draft: issue === null ? null : $.model.draft,
        submitted: issue === "unconfirmed" ? $.model.submitted : null,
        saving: false,
        issue,
        saved: issue === null,
      }),
  },
  view: (h, { draft, submitted, saving, issue, saved, retrying }) => {
    const result = h.queries.travel;
    const current = AsyncResult.getOrElse(result, () => null);

    const conflict =
      issue === "conflict" ||
      (issue === null &&
        submitted === null &&
        draft !== null &&
        current !== null &&
        !sameVersion(draft.base, current));

    const locked = saving || issue !== null || conflict || !AsyncResult.isSuccess(result);
    const busy = saving || readWaiting(result);
    const text = draft?.text ?? current?.travelMinutes?.toString() ?? "";
    const minutes = readMinutes(text);
    const invalid = draft !== null && minutes === null && !locked;
    const heading = h.id("travel-heading");
    const input = h.id("travel-minutes");
    const hint = h.id("travel-hint");
    const disabled = busy || locked;
    const preparation = h.queries.preparation;

    const warn =
      current?.travelMinutes != null &&
      (!AsyncResult.isSuccess(preparation) ||
        (Predicate.isTagged(preparation.value, "Available") && preparation.value.items.length > 0));

    const warning = warn ? h.id("travel-preparation-warning") : undefined;

    return h.section
      .class("event-travel-editor")
      .attrs({
        "aria-labelledby": heading,
        "data-prevent-idle": draft !== null || submitted !== null ? "" : undefined,
        inert: h.props.suspended ? "" : undefined,
      })
      .style({ display: h.props.suspended ? "none" : undefined })
      .children(
        h.h3.id(heading).children("Travel time"),
        h.p("Applies to all occurrences of this event for the household."),
        AsyncResult.isInitial(result) &&
          h.p.attr("role", "status").children("Loading travel time…"),
        AsyncResult.isFailure(result) &&
          h.div(
            h.p.attr("role", "alert").children("Couldn’t load the latest travel time."),
            h.button
              .class("calendar-action")
              .attr("type", "button")
              .on("click", Message.ClickedRetryLoad())
              .children("Retry travel time"),
            retrying && h.p.attr("role", "status").children("Retrying travel time…"),
          ),
        (current !== null || draft !== null || submitted !== null) &&
          h.form
            .attr("novalidate", "")
            .on("submit", Message.SubmittedTravel())
            .children(
              h.label.attr("for", input).children("Travel minutes"),
              h.input
                .id(input)
                .ref(MinutesInput)
                .attrs({
                  inputmode: "numeric",
                  "aria-describedby": warning === undefined ? hint : `${hint} ${warning}`,
                  "aria-invalid": invalid ? "true" : undefined,
                  readonly: locked ? "" : undefined,
                })
                .value(text)
                .on("input", ({ value }) => Message.ChangedMinutes({ text: value })),
              h.p
                .id(hint)
                .children(`Enter a whole number from 1 to ${maxTravelMinutes.toLocaleString()}.`),
              warning !== undefined &&
                h.p
                  .id(warning)
                  .children(
                    "Changing or clearing travel time removes preparation links. The chores stay in Tasks.",
                  ),
              h.div.class("event-travel-actions").children(
                h.button
                  .class("calendar-action")
                  .attrs({
                    type: "submit",
                    "aria-describedby": warning,
                    "aria-disabled":
                      disabled ||
                      draft === null ||
                      minutes === null ||
                      minutes === current?.travelMinutes
                        ? "true"
                        : undefined,
                  })
                  .children("Save travel time"),
                h.button
                  .class("calendar-action")
                  .attrs({
                    type: "button",
                    "aria-describedby": warning,
                    "aria-disabled":
                      disabled || current?.travelMinutes == null ? "true" : undefined,
                  })
                  .on("click", Message.ClearedTravel())
                  .children("Clear travel time"),
              ),
            ),
        saving && h.p.attr("role", "status").children("Saving travel time…"),
        saved && h.p.attr("role", "status").children("Travel time saved."),
        !saving &&
          conflict &&
          h.p
            .attr("role", "alert")
            .children(
              "This event or its travel time changed. Review the event and the latest saved travel time before saving again.",
            ),
        issue === "unavailable" &&
          h.p
            .attr("role", "alert")
            .children(
              "Travel time couldn’t be saved for this event. Check that it is still a timed event.",
            ),
        issue === "unconfirmed" &&
          h.p
            .attr("role", "alert")
            .children(
              "The save couldn’t be confirmed. Retry the same change or review the latest saved travel time.",
            ),
        (conflict || issue !== null) &&
          !saving &&
          h.div.class("event-travel-actions").children(
            current !== null &&
              !busy &&
              h.p(
                current.travelMinutes === null
                  ? "No travel time is saved."
                  : `Saved travel time: ${current.travelMinutes} min`,
              ),
            issue === "unconfirmed" &&
              h.button
                .class("calendar-action")
                .attr("type", "button")
                .on("click", Message.ClickedRetrySave())
                .children("Retry save"),
            current !== null &&
              h.button
                .class("calendar-action")
                .attrs({
                  type: "button",
                  "aria-disabled": busy || !AsyncResult.isSuccess(result) ? "true" : undefined,
                })
                .on("click", Message.ClickedUseLatest())
                .children("Use latest version"),
          ),
      );
  },
});

export const EventTravelEditor = EventTravelEditorNoDeps.pipe(
  Component.provide(
    Layer.mergeAll(
      GetEventTravel.layer,
      GetDeparturePreparation.layer,
      RefreshEventTravel.layer,
      SaveEventTravel.layer,
    ).pipe(Layer.provide([CalendarApi.layer, DeparturePreparationApi.layer])),
  ),
);

/** Add the household settings editors for timed occurrences. */
export function eventTravelEditor<M>(
  h: Html.H<M>,
  occurrence: Occurrence | undefined,
  suspended: boolean,
) {
  if (occurrence === undefined || !("startInstant" in occurrence)) return undefined;

  const {
    event: { calendarId },
    uid,
  } = occurrence;

  return h.div.class("event-settings").children(
    EventTravelEditorNoDeps(h, {
      key: JSON.stringify([calendarId, uid]),
      props: { params: { calendarId, uid }, suspended },
    }),
    eventReminderExceptionEditor(h, occurrence, suspended),
  );
}
