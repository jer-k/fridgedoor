import { GetDeparturePreparation } from "#queries/departure-preparation";
import { GetEventTravel } from "#queries/travel";
import type { EventTravel } from "@fridgedoor/domain/calendar";
import { PreparationUnavailable } from "@fridgedoor/domain/departure-preparation";
import { Effect, Layer, Ref, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { DialogTrigger } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import {
  beforeClosing,
  cleanDeparture,
  departureMessages,
  departureQuestion,
  DepartureDrafts,
} from "../../src/calendar/departure-drafts.ts";
import {
  EventTravelEditorNoDeps,
  RefreshEventTravel,
  SaveEventTravel,
} from "../../src/calendar/event-travel-editor.ts";
import {
  CalendarDetails,
  calendarDetailsId,
  dayDetails,
  eventDetails,
} from "../../src/components/calendar-details.ts";
import { Button } from "../../src/components/ui/button.ts";
import { Grid } from "../../src/components/ui/grid.ts";
import { List, ListRow } from "../../src/components/ui/list-row.ts";
import { Text } from "../../src/components/ui/text.ts";
import { calendarDateLabel } from "../../src/domain/day-range.ts";
import { agendaProps } from "./agenda.cases.ts";

const cases = [
  "timed",
  "all-day",
  "long",
  "populated",
  "empty",
  "travel",
  "summary",
  "editable",
] as const;

const Scenario = Schema.Literals(cases);

type Scenario = typeof Scenario.Type;

const { locale, zone: timeZone } = agendaProps;

function findOccurrence(uid: string) {
  const occurrence = agendaProps.occurrences.find((item) => item.uid === uid);

  if (occurrence === undefined) throw new Error(`Missing Agenda fixture for ${uid}`);

  return occurrence;
}

const pottery = findOccurrence("pottery");

const bookSale = findOccurrence("book-sale");

const workshop = {
  ...pottery,
  event: { ...pottery.event, description: "Bring an apron and pick up your glazed bowls." },
};

const events = {
  timed: workshop,
  editable: workshop,
  "all-day": bookSale,
  long: {
    ...pottery,
    event: {
      ...pottery.event,
      title: "Make hand-painted serving bowls for the neighborhood harvest supper",
      location: "Community arts center, second-floor ceramics studio by the courtyard",
      calendarId: "external",
    },
  },
  travel: { ...workshop, event: { ...workshop.event, rrule: { freq: "WEEKLY" } as const } },
};

const titles = {
  timed: workshop.event.title,
  editable: workshop.event.title,
  summary: calendarDateLabel("2026-10-18", locale),
  "all-day": bookSale.event.title,
  long: events.long.event.title,
  populated: calendarDateLabel("2026-10-18", locale),
  empty: calendarDateLabel("2026-10-21", locale),
  travel: workshop.event.title,
};

const triggerLabels = {
  timed: "Pottery workshop",
  editable: "Editable workshop",
  summary: "Sunday summary",
  "all-day": "Library book sale",
  long: "Harvest supper workshop",
  populated: "Sunday schedule",
  empty: "Wednesday schedule",
  travel: "Pottery workshop travel time",
};

const schedule = ["all-day", "timed"] as const;

const clock = new Intl.DateTimeFormat(locale, { timeStyle: "short", timeZone });

const Close = Html.ref("CalendarDetailsExampleClose", "button");

const travelLayer = Layer.unwrap(
  Effect.gen(function* () {
    const travel = yield* Ref.make<typeof EventTravel.Type>({
      travelMinutes: 20,
      version: "1",
      eventVersion: "1",
    });

    return Layer.mergeAll(
      GetEventTravel.toLayer(() => Ref.get(travel)),
      GetDeparturePreparation.toLayer(() =>
        Effect.succeed(PreparationUnavailable.make({ reason: "recurring" })),
      ),
      RefreshEventTravel.layer,
      SaveEventTravel.toLayer(({ payload }) =>
        Ref.update(travel, ({ version }) => ({
          ...payload,
          version: payload.travelMinutes === null ? null : String(Number(version) + 1),
        })).pipe(Effect.as(SaveEventTravel.success.FinishedSave({ issue: null }))),
      ),
    );
  }),
);

const Message = UiSchema.TaggedEnum({
  ...departureMessages,
  OpenedDetails: { scenario: Scenario },
  ClickedEditEvent: { title: Schema.String },
  SelectedListedEvent: { scenario: Schema.Literals(schedule) },
});

type Message = typeof Message.Type;

function listedEvents(h: Html.H<Message>) {
  return List(h, {
    label: "Scheduled events",
    children: schedule.map((scenario) => {
      const { event, ...occurrence } = events[scenario];

      const timing =
        "startInstant" in occurrence
          ? `${clock.format(new Date(occurrence.startInstant))} – ${clock.format(new Date(occurrence.endInstant))}`
          : "All day";

      return ListRow(h, {
        key: scenario,
        title: event.title,
        detail: timing,
        onPress: Message.SelectedListedEvent({ scenario }),
      });
    }),
  });
}

function selectedDetails(h: Html.H<Message>, detail: Scenario, customTitle?: string) {
  const title = customTitle ?? titles[detail];

  if (detail === "populated" || detail === "summary")
    return dayDetails(
      h,
      title,
      schedule.map((item) => events[item]),
      detail === "populated" ? listedEvents(h) : undefined,
    );

  if (detail === "empty") return dayDetails(h, title, []);

  const occurrence = events[detail];

  const calendar = agendaProps.calendars?.find(
    ({ value }) => value.id === occurrence.event.calendarId,
  );

  const ownerId = calendar?.ownerId;

  const owner = ownerId == null ? ownerId : agendaProps.members?.find(({ id }) => id === ownerId);

  return eventDetails(
    h,
    { ...occurrence, event: { ...occurrence.event, title } },
    locale,
    timeZone,
    {
      calendarName: calendar?.value.name,
      owner,
    },
  );
}

export const CalendarDetailsExample = Html.component({
  name: "CalendarDetailsExample",
  props: Schema.Struct({
    scenario: Schema.optionalKey(Scenario),
    triggerLabel: Schema.optionalKey(Schema.String),
    title: Schema.optionalKey(Schema.String),
  }),
  model: Schema.Struct({
    selection: Schema.NullOr(Schema.Struct({ trigger: Scenario, detail: Scenario })),
    departure: DepartureDrafts,
    editRequest: Schema.NullOr(Schema.String),
  }),
  message: Message,
})
  .make({
    init: () => ({ selection: null, departure: cleanDeparture, editRequest: null }),
    update: {
      OpenedDetails: ($, { scenario }) =>
        $.evolve({ selection: { trigger: scenario, detail: scenario }, editRequest: null }),
      ClickedEditEvent: ($, { title }) => $.evolve({ selection: null, editRequest: title }),
      SelectedListedEvent: ($, { scenario }) =>
        $.model.selection === null
          ? $.model
          : $.evolve({ selection: { ...$.model.selection, detail: scenario } }).run(
              HtmlCommand.Focus.make({ ref: Close, options: { preventScroll: true } }).pipe(
                Command.asNoop,
              ),
            ),
      ChangedDeparture: ($, { editor, state }) =>
        $.evolve({ departure: { ...$.model.departure, [editor]: state } }),
      KeptDeparture: ($) => $.evolve({ departure: { ...$.model.departure, asking: false } }),
      ClosedDetails: ($, { discard }) => {
        const departure = beforeClosing($.model.departure, discard);

        return departure === null
          ? $.evolve({ selection: null, departure: cleanDeparture })
          : $.evolve({ departure });
      },
    },
    view: (h, { selection, departure, editRequest }) => {
      const { scenario, triggerLabel, title } = h.props;

      const detail = selection?.detail;

      const details =
        detail === undefined
          ? null
          : selectedDetails(h, detail, detail === scenario ? title : undefined);

      const triggerId = (kind: Scenario) => h.id("details-trigger", kind);

      const trigger = (kind: Scenario) =>
        Button(h, {
          key: kind,
          id: triggerId(kind),
          label: kind === scenario ? triggerLabel || triggerLabels[kind] : triggerLabels[kind],
          part: (element) =>
            DialogTrigger(h, {
              element,
              props: { open: selection?.trigger === kind, popupId: calendarDetailsId(h) },
              onPress: Message.OpenedDetails({ scenario: kind }),
            }),
        });

      return h.div.class("max-w-168").children(
        scenario === undefined
          ? Grid(h, { minColumn: "medium", children: cases.map(trigger) })
          : trigger(scenario),
        editRequest !== null &&
          Text(h, {
            element: h.p.attr("role", "status"),
            children: [`Requested an edit for “${editRequest}”.`],
          }),
        CalendarDetails(h, details, Message.ClosedDetails({}), {
          triggerId: selection === null ? undefined : triggerId(selection.trigger),
          closeRef: Close,
          edit:
            detail === "editable" &&
            details !== null &&
            Button(h, {
              label: "Edit event",
              onPress: Message.ClickedEditEvent({ title: details.title }),
            }),
          content: [
            detail === "travel" &&
              EventTravelEditorNoDeps(h, {
                key: "travel",
                props: {
                  params: { calendarId: workshop.event.calendarId, uid: workshop.uid },
                  suspended: false,
                },
                onEmit: { ChangedDeparture: Message.ChangedDeparture },
              }),
          ],
          discard: departureQuestion(
            departure,
            Message.KeptDeparture(),
            Message.ClosedDetails({ discard: true }),
          ),
        }),
      );
    },
  })
  .pipe(Component.provide(travelLayer, { local: true }));

const example = (scenario: Scenario) => ({
  props: { scenario, triggerLabel: triggerLabels[scenario], title: titles[scenario] },
});

export const CalendarDetailsCases = Case.make(CalendarDetailsExample, {
  gallery: { props: {} },
  timed: example("timed"),
  "all-day": example("all-day"),
  long: example("long"),
  populated: example("populated"),
  empty: example("empty"),
  travel: example("travel"),
  summary: example("summary"),
  editable: example("editable"),
});
