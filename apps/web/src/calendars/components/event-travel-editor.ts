import { DepartureEvents, type DepartureChange } from "./departure-drafts.ts";
import { readWaiting } from "#api/queries/retry-failed-read";
import { GetDeparturePreparation } from "../queries/get-departure-preparation.ts";
import { ListDeparturePreparation } from "../queries/list-departure-preparation.ts";
import { ListPreparationChoices } from "../queries/list-preparation-choices.ts";
import { GetStoredEvent } from "../queries/get-stored-event.ts";
import { ListEventOccurrences } from "../queries/list-event-occurrences.ts";
import { GetEventTravel } from "../queries/get-event-travel.ts";
import { ListDepartures } from "../queries/list-departures.ts";
import type { Occurrence } from "@fridgedoor/calendar/model";
import { EventTravel, TravelMinutes, maxTravelMinutes } from "@fridgedoor/domain/calendar";
import { Effect, Layer, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Renderer, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Button } from "#components/ui/button";
import { Field } from "#components/ui/field";
import { Heading } from "#components/ui/heading";
import { refreshCw } from "#components/ui/icons/refresh-cw";
import { Input } from "#components/ui/input";
import { Row } from "#components/ui/row";
import { Stack } from "#components/ui/stack";
import { Text } from "#components/ui/text";
import { CalendarApi, DeparturePreparationApi } from "#api/services/api";
import { eventReminderExceptionEditor } from "./event-reminder-exception-editor.ts";
import "./event-travel-editor.css";

const changed = (state: DepartureChange["state"]) =>
  DepartureEvents.ChangedDeparture({ editor: "travel", state });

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
          Effect.timeout("3 seconds"),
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

function travelState(draft: typeof Draft.Type | null) {
  if (draft === null) return "clean";
  const saved = draft.base.travelMinutes;

  return (draft.text === "" ? saved === null : saved !== null && readMinutes(draft.text) === saved)
    ? "clean"
    : "changed";
}

function sameVersion(left: typeof EventTravel.Type, right: typeof EventTravel.Type) {
  return left.version === right.version && left.eventVersion === right.eventVersion;
}

const save = (params: typeof GetEventTravel.args.Type, payload: typeof EventTravel.Type) =>
  SaveEventTravel.make({ params, payload }).pipe(Command.afterRefetch("2 seconds"));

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
  events: DepartureEvents,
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

      return $.evolve({ draft: { text, base }, saved: false }).emit(
        changed(travelState({ text, base })),
      );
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

      return $.evolve({ submitted: payload, saving: true })
        .emit(changed("saving"))
        .run(save($.props.params, payload), focusMinutes);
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

      return $.evolve({
        draft: draft ?? { text: travel.value.travelMinutes.toString(), base: travel.value },
        submitted: payload,
        saving: true,
        saved: false,
      })
        .emit(changed("saving"))
        .run(save($.props.params, payload), focusMinutes);
    },
    ClickedRetryLoad: ($) =>
      $.model.retrying
        ? $.model
        : $.evolve({ retrying: true }).run(
            RefreshEventTravel.make($.props.params).pipe(
              Command.as(Message.FinishedRetryRead()),
              Command.afterRefetch("4 seconds"),
            ),
          ),
    FinishedRetryRead: ($) => $.evolve({ retrying: false }),
    ClickedRetrySave: ($) => {
      const { saving, submitted, issue } = $.model;

      return $.props.suspended || saving || submitted === null || issue !== "unconfirmed"
        ? $.model
        : $.evolve({ saving: true, issue: null })
            .emit(changed("saving"))
            .run(save($.props.params, submitted), focusMinutes);
    },
    ClickedUseLatest: ($) => {
      const travel = $.queries.travel;

      if ($.props.suspended || $.model.saving || !AsyncResult.isSuccess(travel) || travel.waiting)
        return $.model;

      const draft = $.model.draft === null ? null : { ...$.model.draft, base: travel.value };

      return $.evolve({
        draft,
        submitted: null,
        issue: null,
      })
        .emit(changed(travelState(draft)))
        .run(focusMinutes);
    },
    FinishedSave: ($, { issue }) => {
      const draft = issue === null ? null : $.model.draft;

      return $.evolve({
        draft,
        submitted: issue === "unconfirmed" ? $.model.submitted : null,
        saving: false,
        issue,
        saved: issue === null,
      }).emit(changed(issue === "unconfirmed" ? issue : travelState(draft)));
    },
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
    const invalid = text !== "" && minutes === null && !locked;
    const heading = h.id("travel-heading");
    const disabled = busy || locked;
    const preparation = h.queries.preparation;

    const warn =
      current?.travelMinutes != null &&
      (!AsyncResult.isSuccess(preparation) ||
        (Predicate.isTagged(preparation.value, "Available") && preparation.value.items.length > 0));

    const warning = warn ? h.id("travel-preparation-warning") : undefined;

    return Stack(h, {
      element: h.section.attrs({
        "aria-labelledby": heading,
        "data-prevent-idle": draft !== null || submitted !== null ? "" : undefined,
        hidden: h.props.suspended ? "" : undefined,
        inert: h.props.suspended ? "" : undefined,
      }),
      gap: "small",
      children: [
        Heading(h, { level: 3, id: heading, size: "subtitle", children: ["Travel time"] }),
        Text(h, { children: ["Applies to all occurrences of this event for the household."] }),
        AsyncResult.isInitial(result) &&
          Text(h, { element: h.p.attr("role", "status"), children: ["Loading travel time…"] }),
        AsyncResult.isFailure(result) &&
          Row(h, {
            grow: "first",
            children: [
              Text(h, {
                element: h.p.attr("role", "alert"),
                tone: "danger",
                children: ["Couldn’t load the latest travel time."],
              }),
              Button(h, {
                iconOnly: true,
                label: "Retry travel time",
                icon: refreshCw,
                pending: retrying,
                onPress: Message.ClickedRetryLoad(),
              }),
            ],
          }),
        retrying &&
          Text(h, { element: h.p.attr("role", "status"), children: ["Retrying travel time…"] }),
        (current !== null || draft !== null || submitted !== null) &&
          Stack(h, {
            element: h.form.attr("novalidate", "").on("submit", Message.SubmittedTravel()),
            gap: "small",
            children: [
              Field(h, {
                key: "travel-minutes",
                label: "Travel minutes",
                hint: `Enter a whole number from 1 to ${maxTravelMinutes.toLocaleString()}.`,
                invalid,
                control: (field) =>
                  Input(h, {
                    field: {
                      ...field,
                      part: (element) => field.part(element.attr("aria-describedby", warning)),
                    },
                    ref: MinutesInput,
                    kind: "numeric",
                    readOnly: locked,
                    value: text,
                    onInput: (value) => Message.ChangedMinutes({ text: value }),
                  }),
              }),
              warning !== undefined &&
                Text(h, {
                  element: h.p.id(warning),
                  tone: "warning",
                  children: [
                    "Changing or clearing travel time removes preparation links. The chores stay in Tasks.",
                  ],
                }),
              Row(h, {
                justify: "between",
                gap: "small",
                children: [
                  Button(h, {
                    label: "Clear",
                    accessibleLabel: "Clear travel time",
                    describedBy: warning,
                    disabled: disabled || current?.travelMinutes == null,
                    onPress: Message.ClearedTravel(),
                  }),
                  Button(h, {
                    label: "Save",
                    accessibleLabel: "Save travel time",
                    type: "submit",
                    variant: "primary",
                    describedBy: warning,
                    disabled:
                      disabled ||
                      draft === null ||
                      minutes === null ||
                      minutes === current?.travelMinutes,
                  }),
                ],
              }),
            ],
          }),
        saving &&
          Text(h, { element: h.p.attr("role", "status"), children: ["Saving travel time…"] }),
        saved && Text(h, { element: h.p.attr("role", "status"), children: ["Travel time saved."] }),
        !saving &&
          conflict &&
          Text(h, {
            element: h.p.attr("role", "alert"),
            tone: "warning",
            children: [
              "This event or its travel time changed. Review the event and the latest saved travel time before saving again.",
            ],
          }),
        issue === "unavailable" &&
          Text(h, {
            element: h.p.attr("role", "alert"),
            tone: "danger",
            children: [
              "Travel time couldn’t be saved for this event. Check that it is still a timed event.",
            ],
          }),
        issue === "unconfirmed" &&
          Text(h, {
            element: h.p.attr("role", "alert"),
            tone: "warning",
            children: [
              "The save couldn’t be confirmed. Retry the same change or review the latest saved travel time.",
            ],
          }),
        (conflict || issue !== null) &&
          !saving &&
          Stack(h, {
            gap: "small",
            children: [
              current !== null &&
                !busy &&
                Text(h, {
                  children: [
                    current.travelMinutes === null
                      ? "No travel time is saved."
                      : `Saved travel time: ${current.travelMinutes} min`,
                  ],
                }),
              Row(h, {
                gap: "small",
                justify: "end",
                children: [
                  current !== null &&
                    Button(h, {
                      label: "Use latest",
                      accessibleLabel: "Use latest version",
                      disabled: busy || !AsyncResult.isSuccess(result),
                      onPress: Message.ClickedUseLatest(),
                    }),
                  issue === "unconfirmed" &&
                    Button(h, {
                      iconOnly: true,
                      label: "Retry save",
                      icon: refreshCw,
                      onPress: Message.ClickedRetrySave(),
                    }),
                ],
              }),
            ],
          }),
      ],
    });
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

export function eventTravelEditor<M>(
  h: Html.H<M>,
  occurrence: Occurrence | undefined,
  suspended: boolean,
  onChange: (change: DepartureChange) => M,
) {
  if (occurrence === undefined || !("startInstant" in occurrence)) return undefined;

  const {
    event: { calendarId },
    uid,
  } = occurrence;

  return Stack(h, {
    gap: "large",
    children: [
      EventTravelEditorNoDeps(h, {
        key: JSON.stringify([calendarId, uid]),
        props: { params: { calendarId, uid }, suspended },
        onEmit: { ChangedDeparture: onChange },
      }),
      eventReminderExceptionEditor(h, occurrence, suspended),
    ],
  });
}
