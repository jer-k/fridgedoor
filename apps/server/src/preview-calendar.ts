import { DateValue, ZonedValue, type Event } from "@fridgedoor/calendar/model";

export const previewCalendarId = "demo-google-preview";

const timeZone = "America/Los_Angeles";

/** Public fields checked against Google. All-day ends are exclusive, timed values are Pacific wall times. */
const snapshot: ReadonlyArray<
  readonly [title: string, location: string, start: string, end: string, weeks: number]
> = [
  ["River trail run", "Heron Bridge", "2026-12-25T07:00", "2026-12-25T07:45", 18],
  ["Coffee with the neighbors", "Poppy Cafe", "2026-12-25T09:30", "2026-12-25T10:15", 18],
  ["Open studio", "Clay Room", "2026-12-25T11:00", "2026-12-25T12:30", 18],
  ["Robotics team check-in", "Maker Lab", "2026-12-25T13:30", "2026-12-25T14:15", 18],
  ["Junior swim club", "West Pool", "2026-12-25T15:45", "2026-12-25T17:00", 18],
  ["Pizza and board games", "The Loft", "2026-12-25T18:00", "2026-12-25T20:00", 18],
  ["Farmers market", "Maple Square", "2026-12-26T08:00", "2026-12-26T09:30", 18],
  ["Comets soccer match", "Linden Field", "2026-12-26T09:00", "2026-12-26T10:30", 18],
  ["Story hour", "Birch Library", "2026-12-26T10:15", "2026-12-26T11:00", 18],
  ["Picnic with friends", "Fern Park", "2026-12-26T12:00", "2026-12-26T13:30", 18],
  ["Stage crew workshop", "Fox Theater", "2026-12-26T14:30", "2026-12-26T16:00", 18],
  ["Movie night", "Neighborhood cinema", "2026-12-26T19:00", "2026-12-26T21:15", 18],
  ["Breakfast club", "The Griddle", "2026-12-27T08:30", "2026-12-27T10:00", 18],
  ["Hike the ridge loop", "Owl Trailhead", "2026-12-27T10:30", "2026-12-27T12:30", 18],
  ["Orchestra rehearsal", "Cedar Hall", "2026-12-27T13:00", "2026-12-27T14:30", 18],
  ["Skate with friends", "North Rink", "2026-12-27T15:00", "2026-12-27T16:30", 18],
  ["Meal prep", "Home", "2026-12-27T17:00", "2026-12-27T18:00", 18],
  ["Call grandparents", "Home", "2026-12-27T19:00", "2026-12-27T19:30", 18],
  ["Lap swimming", "West Pool", "2026-12-28T06:45", "2026-12-28T07:30", 18],
  ["School carpool", "Oak School", "2026-12-28T08:10", "2026-12-28T08:35", 18],
  ["Weekly planning", "Studio B", "2026-12-28T09:30", "2026-12-28T10:00", 18],
  ["Lunch walk", "Duck Pond", "2026-12-28T12:00", "2026-12-28T12:45", 18],
  ["Art club", "Oak School", "2026-12-28T15:15", "2026-12-28T16:45", 18],
  ["Comets practice", "Linden Field", "2026-12-28T16:15", "2026-12-28T17:30", 18],
  ["Community choir", "Cedar Hall", "2026-12-28T19:00", "2026-12-28T20:30", 18],
  ["Breakfast with Sam", "Toast House", "2026-12-29T07:15", "2026-12-29T08:00", 18],
  ["Design review", "Studio A", "2026-12-29T09:00", "2026-12-29T10:30", 18],
  ["Yoga on the green", "Fern Park", "2026-12-29T11:45", "2026-12-29T12:30", 18],
  ["Violin lesson", "Music Annex", "2026-12-29T15:30", "2026-12-29T16:15", 18],
  ["Science club", "Maker Lab", "2026-12-29T16:00", "2026-12-29T17:00", 18],
  ["Indoor climbing", "Boulder Barn", "2026-12-29T18:30", "2026-12-29T20:00", 18],
  ["Cycle to the marina", "Harbor Gate", "2026-12-30T07:00", "2026-12-30T07:40", 18],
  ["Reading buddies", "Oak School", "2026-12-30T08:30", "2026-12-30T09:15", 18],
  ["Garden volunteers", "Birch Gardens", "2026-12-30T10:00", "2026-12-30T11:30", 18],
  ["Early pickup", "Oak School", "2026-12-30T13:15", "2026-12-30T13:45", 18],
  ["Dance rehearsal", "Studio C", "2026-12-30T15:00", "2026-12-30T16:30", 18],
  ["Soup kitchen shift", "Maple Hall", "2026-12-30T17:30", "2026-12-30T18:45", 18],
  ["Pilates class", "Loft Studio", "2026-12-31T06:45", "2026-12-31T07:30", 18],
  ["Project roundup", "Studio B", "2026-12-31T09:00", "2026-12-31T09:45", 18],
  ["Lunch with Alex", "Peach Cafe", "2026-12-31T12:15", "2026-12-31T13:15", 18],
  ["Chess club", "Birch Library", "2026-12-31T15:30", "2026-12-31T17:00", 18],
  ["Basketball practice", "East Gym", "2026-12-31T16:45", "2026-12-31T18:00", 18],
  ["Bake bread for Friday", "Home", "2026-12-31T19:00", "2026-12-31T20:00", 18],
  ["Winter break", "Oak School", "2026-12-25", "2027-01-04", 1],
  ["New Year lantern walk", "Maple Square", "2026-12-31T22:30", "2027-01-01T00:30", 1],
  ["Polar bear plunge", "Sunrise Beach", "2027-01-01T09:15", "2027-01-01T10:30", 1],
  ["Snowshoe weekend", "Pine Lodge", "2027-01-09", "2027-01-11", 1],
  ["School science fair", "Oak School", "2027-01-21T17:00", "2027-01-21T19:00", 1],
  ["Community theater opening night", "Fox Theater", "2027-01-29T19:30", "2027-01-29T22:00", 1],
  ["Cabin trip", "Eagle Lake", "2027-02-05", "2027-02-08", 1],
  ["Friendship card exchange", "Oak School", "2027-02-12", "2027-02-13", 1],
  ["Winter tournament", "East Gym", "2027-02-20T08:00", "2027-02-20T13:00", 1],
  ["Book festival", "Birch Library", "2027-02-27", "2027-03-01", 1],
  ["Robotics regional finals", "Expo Hall", "2027-03-06T09:00", "2027-03-06T17:00", 1],
  ["Stargazing campout", "Blue Peak", "2027-03-13T19:00", "2027-03-14T08:00", 1],
  ["Spring concert", "Cedar Hall", "2027-03-19T18:45", "2027-03-19T20:30", 1],
  ["Spring break", "Oak School", "2027-03-29", "2027-04-03", 1],
  ["Beach cleanup", "Sunrise Beach", "2027-04-10T08:45", "2027-04-10T11:15", 1],
  ["Plant swap", "Birch Gardens", "2027-04-17", "2027-04-18", 1],
  ["Earth Day field trip", "Heron Reserve", "2027-04-22T08:30", "2027-04-22T15:15", 1],
  ["Spring showcase", "Fox Theater", "2027-04-28T17:30", "2027-04-28T19:00", 1],
];

function time(value: string) {
  return value.includes("T")
    ? ZonedValue.make({ value: `${value}:00`, timeZone })
    : DateValue.make({ value });
}

/** This copy has no provider identifiers, account, polling schedule or write grant. */
export function previewCalendar() {
  const events = snapshot.map(([title, location, start, end, weeks], index): Event => ({
    calendarId: previewCalendarId,
    uid: `preview-${index + 1}`,
    title,
    location,
    start: time(start),
    end: time(end),
    ...(weeks > 1 && { rrule: { freq: "WEEKLY", count: weeks } }),
  }));

  return {
    calendar: {
      id: previewCalendarId,
      name: "Google test · snapshot",
      colour: "#087c82",
      timeZone,
    },
    events,
  };
}
