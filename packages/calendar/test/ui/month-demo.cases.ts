import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Schema } from "effect";
import { agendaGroups } from "../../src/layout.ts";
import { addDays } from "../../src/layout-dates.ts";
import { MiniMonthMarkup } from "./mini-month.cases.ts";
import { MiniMonth } from "../../src/ui/mini-month.ts";
import { householdMonth, MonthMarkup } from "./month.cases.ts";
import { MonthGrid } from "../../src/ui/month.ts";

const messages = UiSchema.TaggedEnum({
  PressedDay: { day: Schema.String },
  PressedOccurrence: { day: Schema.String, occurrenceId: Schema.String },
  PressedOverflow: { day: Schema.String },
  RequestedMonth: { month: Schema.String },
});

const month = householdMonth.month;

const occurrences = householdMonth.occurrences.map(({ occurrence }) => occurrence);

const groups = agendaGroups(
  occurrences,
  { from: "2026-10-25", to: "2026-12-09" },
  householdMonth.zone,
);

const busyDays = groups.map(({ day }) => day);

const MonthDemo = Html.component({
  name: "MonthDemo",
  props: Schema.Struct({ look: Schema.Literals(["gallery", "ambient", "fridge-door"]) }),
  model: Schema.Struct({
    month: Schema.String,
    day: Schema.String,
    occurrenceId: Schema.NullOr(Schema.String),
  }),
  message: messages,
}).make({
  init: () => ({ month, day: "2026-11-19", occurrenceId: null }),
  update: {
    PressedDay: ($, { day }) => $.evolve({ day, month: day.slice(0, 7), occurrenceId: null }),
    PressedOccurrence: ($, { day, occurrenceId }) => $.evolve({ day, occurrenceId }),
    PressedOverflow: ($, { day }) => $.evolve({ day, occurrenceId: null }),
    RequestedMonth: ($, { month }) => $.evolve({ month }),
  },
  view: (h, model) => {
    const props = { ...householdMonth, month: model.month, selectedDay: model.day };

    const plan = agendaGroups(
      occurrences,
      { from: model.day, to: addDays(model.day, 1) },
      props.zone,
    )[0];

    const dateLabel = new Intl.DateTimeFormat(props.locale, {
      dateStyle: "full",
      timeZone: "UTC",
    }).format(Date.parse(model.day));

    if (model.occurrenceId !== null) {
      props.selectedOccurrence = {
        day: model.day,
        occurrenceId: model.occurrenceId,
        calendarId: "test-calendar",
      };
    }

    return h.main
      .class("month-demo")
      .attr("data-look", h.props.look)
      .children(
        h.header.class("month-demo-header").children(h.h1("Household calendar")),
        h.div.class("month-demo-layout").children(
          MonthGrid(h, {
            props,
            onEmit: {
              PressedDay: messages.PressedDay,
              PressedOccurrence: messages.PressedOccurrence,
              PressedOverflow: messages.PressedOverflow,
              RequestedMonth: messages.RequestedMonth,
            },
            view: (monthGrid) =>
              h.section
                .class("month-demo-main")
                .children(h.h2(monthGrid.title), MonthMarkup(h, monthGrid)),
          }),
          h.aside.class("month-demo-sidebar").children(
            MiniMonth(h, {
              props: {
                month: props.month,
                selectedDay: props.selectedDay,
                zone: props.zone,
                locale: props.locale,
                now: props.now,
                weekStartsOn: 0,
                busyDays,
              },
              onEmit: { PressedDay: messages.PressedDay, RequestedMonth: messages.RequestedMonth },
              view: (miniMonth) => MiniMonthMarkup(h, miniMonth),
            }),
            h.section
              .class("month-demo-plans")
              .attr("aria-label", "Daily plans")
              .children(
                h.h3(dateLabel),
                plan === undefined
                  ? h.p("No plans")
                  : h.ul(
                      plan.items.map(({ occurrence }) =>
                        h.li
                          .key(occurrence.id)
                          .attr(
                            "data-selected",
                            occurrence.id === model.occurrenceId ? "" : undefined,
                          )
                          .children(occurrence.event.title),
                      ),
                    ),
              ),
          ),
        ),
      );
  },
});

/** Coordinated month and mini-month in each calendar look. */
export const MonthDemoCases = Case.make(MonthDemo, {
  gallery: { props: { look: "gallery" } },
  ambient: { props: { look: "ambient" } },
  "fridge-door": { props: { look: "fridge-door" } },
});
