import { CalendarDetails, calendarDetailsId, eventDetails } from "#components/calendar-details";
import { calendarDayRange } from "#domain/day-range";
import { Occurrence } from "@fridgedoor/calendar/model";
import type { StoredCalendar } from "@fridgedoor/domain/calendar";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { PeopleSchedule, peopleDetailTriggerId } from "../../src/calendar/people-view.ts";
import { household } from "../tasks/board-fixtures.ts";
import { allDay, timed } from "../today/today-fixtures.ts";

const date = "2026-12-12";

const timeZone = "America/Los_Angeles";

const locale = "en-US";

const calendars: ReadonlyArray<typeof StoredCalendar.Type> = [
  {
    value: { id: "family", name: "School", colour: "#b85d37", timeZone },
    ownerId: "ada",
    source: "local",
    version: "1",
  },
  {
    value: { id: "sports", name: "Sports", colour: "#356b73", timeZone },
    ownerId: "ada",
    source: "local",
    version: "1",
  },
  {
    value: { id: "max", name: "Max’s calendar", colour: "#986894", timeZone },
    ownerId: "max",
    source: "local",
    version: "1",
  },
  {
    value: { id: "shared", name: "Household", colour: "#326645", timeZone },
    ownerId: null,
    source: "local",
    version: "1",
  },
];

const occurrences = [
  allDay("School winter fair", date, "2026-12-13"),
  timed("Overnight trip", "2026-12-12T04:30:00Z", "2026-12-12T16:00:00Z"),
  timed("Choir rehearsal", "2026-12-12T17:30:00Z", "2026-12-12T18:30:00Z"),
  timed("Swim practice", "2026-12-12T18:00:00Z", "2026-12-12T19:15:00Z", "sports"),
  timed("Piano lesson", "2026-12-12T19:15:00Z", "2026-12-12T19:45:00Z"),
  timed("Walk at the arboretum", "2026-12-12T22:00:00Z", "2026-12-12T23:30:00Z"),
  timed("Walk at the arboretum", "2026-12-12T22:00:00Z", "2026-12-12T23:30:00Z", "max"),
  timed("Dinner with Grandma", "2026-12-13T01:30:00Z", "2026-12-13T03:00:00Z", "shared"),
];

const members = household.map((person) =>
  person.id === "rosa" ? { ...person, name: "Rosa de la Cruz-Montgomery" } : person,
);

export const peopleDay = { date, timeZone, members, calendars, occurrences };

const Message = UiSchema.TaggedEnum({
  PressedOccurrence: { day: Schema.String, calendarId: Schema.String, occurrenceId: Schema.String },
  ClosedDetails: {},
});

const PeopleScheduleExample = Html.component({
  name: "PeopleScheduleExample",
  props: Schema.Struct({
    member: Schema.optional(Schema.String),
    empty: Schema.optional(Schema.Boolean),
  }),
  model: Schema.NullOr(Occurrence),
  message: Message,
}).make({
  init: () => null,
  update: {
    PressedOccurrence: (_, { calendarId, occurrenceId }) =>
      occurrences.find(({ id, event }) => id === occurrenceId && event.calendarId === calendarId) ??
      null,
    ClosedDetails: () => null,
  },
  view: (h, selection) => {
    const { member, empty } = h.props;
    const visible = calendars.filter(({ ownerId }) => member === undefined || member === ownerId);

    const calendar =
      selection && visible.find(({ value }) => value.id === selection.event.calendarId);

    const triggerId = selection
      ? peopleDetailTriggerId(h, {
          day: date,
          calendarId: selection.event.calendarId,
          occurrenceId: selection.id,
        })
      : undefined;

    return h.div(
      PeopleSchedule(h, {
        ...peopleDay,
        member,
        calendars: visible,
        occurrences: empty ? [] : occurrences,
        range: calendarDayRange(Temporal.PlainDate.from(date), timeZone).dates,
        locale,
        popupId: calendarDetailsId(h),
        openTriggerId: triggerId,
        onPress: Message.PressedOccurrence,
      }),
      CalendarDetails(
        h,
        selection &&
          eventDetails(h, selection, locale, timeZone, { calendarName: calendar?.value.name }),
        Message.ClosedDetails(),
        triggerId,
      ),
    );
  },
});

export const PeopleScheduleCases = Case.make(PeopleScheduleExample, {
  household: { props: {} },
  selected: { props: { member: "ada" } },
  empty: { props: { empty: true } },
});
