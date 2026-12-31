import { calendarDayRange } from "#domain/calendars/day-range";
import { it } from "@effect/vitest";
import { Occurrence } from "@fridgedoor/calendar/model";
import { Effect, Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { PeopleSchedule } from "#calendars/components/people-view";
import { timed } from "../../today/components/today-fixtures.ts";
import { peopleDay } from "./people-view.cases.ts";

const { timeZone, members, calendars } = peopleDay;

const date = "2026-11-01";

const range = calendarDayRange(Temporal.PlainDate.from(date), timeZone).dates;

const Message = UiSchema.TaggedEnum({ PressedOccurrence: {} });

const Schedule = Html.component({
  name: "PeopleScheduleScene",
  props: Schema.Struct({ occurrences: Schema.Array(Occurrence) }),
  model: Schema.Null,
  message: Message,
}).make({
  init: () => null,
  update: { PressedOccurrence: () => null },
  view: (h) =>
    PeopleSchedule(h, {
      date,
      range,
      timeZone,
      locale: "en-US",
      members,
      calendars,
      occurrences: h.props.occurrences,
      popupId: h.id("event-details"),
      onPress: () => Message.PressedOccurrence(),
    }),
});

const event = (title: string, start: string, end: string) =>
  timed(title, `${date}T${start}:00Z`, `${date}T${end}:00Z`);

const button = (name: RegExp) => HtmlLocator.role("button", { name });

it.effect("marks chained and nested conflicts using half-open busy intervals", () =>
  Effect.gen(function* () {
    const openHouse = event("Open house", "18:45", "21:00");

    const scene = yield* HtmlScene.make(Schedule, {
      occurrences: [
        event("Long rehearsal", "17:00", "18:00"),
        event("Quick run-through", "17:10", "17:20"),
        event("Stage setup", "17:30", "17:40"),
        event("Sound check", "17:55", "18:15"),
        event("Costume fitting", "18:10", "18:30"),
        event("Pickup", "18:30", "19:00"),
        event("Reminder", "18:50", "18:50"),
        { ...openHouse, event: { ...openHouse.event, transparency: "transparent" } },
        event("Dinner", "19:30", "20:00"),
      ],
    });

    for (const title of [
      /Long rehearsal/u,
      /Quick run-through/u,
      /Stage setup/u,
      /Sound check/u,
      /Costume fitting/u,
    ]) {
      scene.expect(button(title)).toHaveText(/M · Overlap/u);
    }

    for (const title of [/Pickup/u, /Reminder/u, /Open house/u, /Dinner/u]) {
      scene.expect(button(title)).toExist();
    }

    scene.expect(button(/Overlap.*(?:Pickup|Reminder|Open house|Dinner)/u)).toBeAbsent();
  }),
);

it.effect("uses actual instants through the fall-back hour and labels continued events", () =>
  Effect.gen(function* () {
    const checkIn = (id: string, hour: string) => {
      const visit = event(id, `${hour}:10`, `${hour}:30`);

      return { ...visit, event: { ...visit.event, title: "Check-in" } };
    };

    const scene = yield* HtmlScene.make(Schedule, {
      occurrences: [
        timed("Overnight trip", "2026-11-01T06:30:00Z", "2026-11-01T07:30:00Z"),
        checkIn("early", "08"),
        checkIn("late", "09"),
        event("Clock change", "08:45", "09:05"),
        timed("Night shift", "2026-11-02T07:30:00Z", "2026-11-02T08:30:00Z"),
      ],
    });

    scene.expect(button(/Overnight trip/u)).toHaveText(/^Until 12:30 AM/u);
    scene.expect(button(/Night shift/u)).toHaveText(/^From 11:30 PM · Continues/u);
    scene.expect(button(/Clock change/u)).toHaveText(/1:45 AM GMT-7 – 1:05 AM GMT-8/u);
    scene.expect(button(/1:10 AM GMT-7 – 1:30 AM GMT-7.*Check-in/u)).toExist();
    scene.expect(button(/1:10 AM GMT-8 – 1:30 AM GMT-8.*Check-in/u)).toExist();
    scene.expect(button(/GMT.*Night shift/u)).toBeAbsent();
    scene.expect(button(/Overlap/u)).toBeAbsent();
  }),
);
