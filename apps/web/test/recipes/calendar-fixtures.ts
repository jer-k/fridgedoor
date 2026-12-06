import { DateValue, Event, UtcValue, type Occurrence } from "@fridgedoor/calendar/model";

/** Calendar display time zone shared by the recipes. */
export const zone = "America/Los_Angeles";

/** Start of the first displayed week. */
export const weekStart = "2026-11-01";

const start = UtcValue.make({ value: "2026-11-02T18:00:00Z" });

const end = UtcValue.make({ value: "2026-11-02T19:00:00Z" });

const swim = Event.make({ calendarId: "family", uid: "swim", title: "Swim practice", start, end });

const tripStart = DateValue.make({ value: "2026-11-11" });

const tripEnd = DateValue.make({ value: "2026-11-13" });

const trip = Event.make({
  calendarId: "family",
  uid: "trip",
  title: "Family visit",
  start: tripStart,
  end: tripEnd,
});

const sample: ReadonlyArray<Occurrence> = [
  {
    uid: swim.uid,
    id: swim.uid,
    overridden: false,
    recurrenceId: start,
    event: swim,
    start,
    end,
    startInstant: start.value,
    endInstant: end.value,
  },
  {
    uid: trip.uid,
    id: trip.uid,
    overridden: false,
    recurrenceId: trip.start,
    event: trip,
    start: tripStart,
    end: tripEnd,
  },
];

/** Sample occurrences spanning two weeks, shared by the paging cases. */
export const sampleItems = sample.map((occurrence) => ({ occurrence, colour: "#5682ce" }));
