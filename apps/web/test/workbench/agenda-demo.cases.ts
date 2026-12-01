import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Event, UtcValue } from "@fridgedoor/calendar/model";
import { Agenda, AgendaProps } from "@fridgedoor/calendar/ui";
import { Schema } from "effect";
import { CarouselDemo } from "./carousel-demo.ts";
import { Look } from "./photo-fixtures.ts";

const day = "2025-11-30";

const appointments = [
  {
    id: "market",
    title: "Farmers market",
    start: "2025-11-30T18:00:00Z",
    end: "2025-11-30T19:30:00Z",
    colour: "#c45c78",
  },
  {
    id: "swim",
    title: "Swim practice · Leo",
    start: "2025-11-30T23:00:00Z",
    end: "2025-11-30T23:45:00Z",
    colour: "#547cce",
  },
  {
    id: "dinner",
    title: "Dinner at Grandma’s",
    start: "2025-12-01T02:30:00Z",
    end: "2025-12-01T04:00:00Z",
    colour: "#468071",
  },
];

const agendaProps: AgendaProps = {
  range: { from: day, to: "2025-12-01" },
  now: "2025-11-30T16:00:00Z",
  zone: "America/Los_Angeles",
  locale: "en-US",
  occurrences: appointments.map(({ id, title, start, end, colour }) => {
    const from = UtcValue.make({ value: start });
    const to = UtcValue.make({ value: end });

    return {
      colour,
      occurrence: {
        id,
        uid: id,
        recurrenceId: from,
        start: from,
        end: to,
        startInstant: start,
        endInstant: end,
        overridden: false,
        event: Event.make({ calendarId: "household", uid: id, title, start: from, end: to }),
      },
    };
  }),
};

const OccurrenceSelection = Schema.Struct({
  calendarId: Schema.String,
  occurrenceId: Schema.String,
  day: Schema.String,
});

const AgendaDemoMessage = UiSchema.TaggedEnum({
  PressedAgendaDay: { day: Schema.String },
  PressedAgendaOccurrence: OccurrenceSelection.fields,
});

const AgendaDemo = Html.component({
  name: "AgendaDemo",
  props: Schema.Struct({ look: Look }),
  model: Schema.Struct({
    selectedDay: Schema.NullOr(Schema.String),
    selectedOccurrence: Schema.NullOr(OccurrenceSelection),
  }),
  message: AgendaDemoMessage,
}).make({
  init: () => ({ selectedDay: null, selectedOccurrence: null }),
  update: {
    PressedAgendaDay: ($, { day }) => $.evolve({ selectedDay: day, selectedOccurrence: null }),
    PressedAgendaOccurrence: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({ selectedDay: null, selectedOccurrence: { day, calendarId, occurrenceId } }),
  },
  view: (h, model) => {
    let props = agendaProps;

    if (model.selectedDay !== null) props = { ...props, selectedDay: model.selectedDay };

    if (model.selectedOccurrence !== null) {
      props = { ...props, selectedOccurrence: model.selectedOccurrence };
    }

    return h.main
      .class("photo-demo agenda-home")
      .attr("data-look", h.props.look)
      .children(
        h.header
          .class("agenda-home-header")
          .children(
            h.h1.children("Good morning"),
            h.time.attr("datetime", day).children("Sunday, November 30"),
          ),
        CarouselDemo(h, { props: { layout: "cards", look: h.props.look } }),
        Agenda(h, {
          props,
          onEmit: {
            PressedDay: AgendaDemoMessage.PressedAgendaDay,
            PressedOccurrence: AgendaDemoMessage.PressedAgendaOccurrence,
          },
          view: (agenda) =>
            agenda
              .root(h.section.class("agenda-home-today"))
              .children(
                h.h2.children("Today"),
                agenda
                  .list(h.ul)
                  .children(
                    agenda.days.map((day) =>
                      day
                        .group(h.li.key(day.day))
                        .children(
                          day.heading(h.h3).children(day.button(h.button).children(day.label)),
                          day
                            .list(h.ul)
                            .children(
                              day.items.map((item) =>
                                item
                                  .row(h.li.key(item.key))
                                  .children(
                                    item
                                      .button(h.button)
                                      .children(
                                        item.timePart(h.span).children(item.time),
                                        item.titlePart(h.span).children(item.title),
                                      ),
                                  ),
                              ),
                            ),
                        ),
                    ),
                  ),
              ),
        }),
      );
  },
});

export const AgendaDemoCases = Case.make(AgendaDemo, {
  "home-gallery": { props: { look: "gallery" } },
  "home-ambient": { props: { look: "ambient" } },
  "home-fridge-door": { props: { look: "fridge-door" } },
});
