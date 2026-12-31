import { DateValue, Occurrence, TimeZone, UtcValue } from "@fridgedoor/calendar/model";
import { MemberDetails } from "@fridgedoor/domain/members";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { EventCard } from "../../src/components/event-card.ts";

export const eventCardExampleProps = Schema.Struct({
  occurrence: Occurrence,
  timeZone: TimeZone,
  locale: Schema.String,
  owner: Schema.optionalKey(Schema.NullOr(MemberDetails)),
  calendarName: Schema.optionalKey(Schema.String),
  title: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  note: Schema.optionalKey(Schema.String),
  ownerName: Schema.optionalKey(Schema.String),
  unknownOwnerLabel: Schema.optionalKey(Schema.String),
  direction: Schema.Literals(["ltr", "rtl"]),
  density: Schema.optionalKey(Schema.Literal("wall")),
});

export const EventCardExample = Html.component({
  name: "EventCardExample",
  props: eventCardExampleProps,
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: {},
  view: (h) => {
    const { direction, density, location, note, ownerName, unknownOwnerLabel, ...options } =
      h.props;

    const occurrence = {
      ...options.occurrence,
      event: {
        ...options.occurrence.event,
        ...(location !== undefined && { location }),
        ...(note !== undefined && { description: note }),
      },
    };

    const owner =
      ownerName === undefined
        ? options.owner
        : { name: ownerName, colour: options.owner?.colour ?? libraryVisit.owner.colour };

    return h.div
      .attrs({ dir: direction, "data-density": density })
      .class("w-full max-w-2xl min-w-0")
      .children(
        EventCard(h, {
          ...options,
          occurrence,
          owner,
          labels: unknownOwnerLabel === undefined ? {} : { unknownOwner: unknownOwnerLabel },
        }),
      );
  },
});

function timed(uid: string, title: string, startInstant: string, endInstant: string) {
  const start = UtcValue.make({ value: startInstant });
  const end = UtcValue.make({ value: endInstant });

  return {
    id: JSON.stringify([uid, startInstant]),
    uid,
    recurrenceId: start,
    overridden: false,
    start,
    end,
    startInstant,
    endInstant,
    event: { calendarId: "household", uid, title, start, end },
  } satisfies Occurrence;
}

function allDay(endDate: string) {
  const start = DateValue.make({ value: "2026-06-12" });
  const end = DateValue.make({ value: endDate });

  return {
    id: '["science-fair","2026-06-12"]',
    uid: "science-fair",
    recurrenceId: start,
    overridden: false,
    start,
    end,
    event: { calendarId: "household", uid: "science-fair", title: "Science fair", start, end },
  } satisfies Occurrence;
}

const library = timed(
  "library",
  "Library volunteer night",
  "2026-06-13T00:30:00Z",
  "2026-06-13T01:45:00Z",
);

const libraryDetails = {
  ...library,
  event: {
    ...library.event,
    location: "  Cedar Library, west entrance  ",
    description: 'Bring the signed form.\n<img src="https://example.invalid/notice.png">',
  },
};

const point = timed("check-in", " ", "2026-11-01T09:30:00Z", "2026-11-01T09:30:00Z");

const display = { locale: "en-US", timeZone: "America/Los_Angeles", direction: "ltr" } as const;

const libraryVisit = {
  ...display,
  occurrence: libraryDetails,
  owner: { name: "Celia Vale", colour: "#ba5c46" },
};

const readableVisit = {
  ...display,
  occurrence: library,
  title: "Library volunteer night",
  location: "Cedar Library, west entrance",
  note: "Bring the signed form.\nMeet beside the returns desk.",
  owner: libraryVisit.owner,
  ownerName: libraryVisit.owner.name,
  calendarName: "Family plans",
};

export const EventCardCases = Case.make(EventCardExample, {
  timed: { props: libraryVisit },
  "timed-review": { props: readableVisit },
  "all-day": { props: { ...display, occurrence: allDay("2026-06-15") } },
  "all-day-single": { props: { ...display, occurrence: allDay("2026-06-13") } },
  unowned: {
    props: {
      ...display,
      occurrence: library,
      title: "Neighborhood planning meeting",
      location: "Community room",
      owner: null,
      calendarName: "Household",
    },
  },
  "owner-absent": {
    props: {
      ...display,
      occurrence: library,
      title: "City recycling pickup",
      calendarName: "City services",
      unknownOwnerLabel: "Owner unknown",
    },
  },
  overnight: {
    props: {
      ...display,
      timeZone: "UTC",
      occurrence: timed(
        "countdown",
        "New Year’s Eve",
        "2026-12-31T23:00:00Z",
        "2027-01-01T02:00:00Z",
      ),
    },
  },
  "clock-change": {
    props: {
      ...display,
      occurrence: timed("stargazing", "Stargazing", "2026-11-01T08:30:00Z", "2026-11-01T09:30:00Z"),
    },
  },
  "single-instant": {
    props: {
      ...display,
      occurrence: { ...point, event: { ...point.event, description: "  ", location: "\n " } },
    },
  },
  wall: { props: { ...libraryVisit, density: "wall" } },
  "fractional-offset": {
    props: { ...libraryVisit, density: "wall", timeZone: "America/St_Johns" },
  },
  rtl: {
    props: {
      ...display,
      locale: "ar",
      direction: "rtl",
      occurrence: {
        ...library,
        event: {
          ...library.event,
          title: "زيارة المكتبة مع العائلة",
          location: "مكتبة الحي",
          description:
            "أحضر بطاقة المكتبة.\nhttps://example.invalid/events/family-library-visit-and-neighborhood-reading-program",
        },
      },
      owner: { name: "نور حداد", colour: "#3979a8" },
    },
  },
} as const);
