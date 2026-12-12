import { Event, UtcValue } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { UpNextCard, type UpNextOccurrence } from "../../src/components/up-next-card.ts";

const timeZone = "America/Los_Angeles";

const morning = "2026-10-18T16:30:00Z";

function timedOccurrence(
  details: Pick<Event, "uid" | "title" | "location">,
  startInstant: string,
  endInstant: string,
): UpNextOccurrence {
  const start = UtcValue.make({ value: startInstant });
  const end = UtcValue.make({ value: endInstant });

  return {
    id: JSON.stringify([details.uid, `instant:${startInstant}`]),
    uid: details.uid,
    recurrenceId: start,
    overridden: false,
    start,
    end,
    startInstant,
    endInstant,
    event: Event.make({ ...details, calendarId: "weekend", start, end }),
  };
}

const events = {
  appointment: timedOccurrence(
    { uid: "garden-visit", title: "Morning at the garden", location: "West entrance, Cedar Grove" },
    morning,
    "2026-10-18T17:15:00Z",
  ),
  "long-title": timedOccurrence(
    {
      uid: "garden-workshop",
      title: "NeighborhoodSeedLibraryWorkshopAndAutumnPlantExchange Planning Session",
    },
    morning,
    "2026-10-18T18:00:00Z",
  ),
  overnight: timedOccurrence(
    { uid: "meteor-watch", title: "Meteor watch" },
    "2026-10-19T06:45:00Z",
    "2026-10-19T08:15:00Z",
  ),
  "fall-back": timedOccurrence(
    { uid: "observatory-visit", title: "Late night at the observatory" },
    "2026-11-01T08:50:00Z",
    "2026-11-01T09:10:00Z",
  ),
  instant: timedOccurrence(
    { uid: "registration-opens", title: "Garden registration opens" },
    morning,
    morning,
  ),
};

const UpNextExampleProps = Schema.Struct({
  event: Schema.Literals(["appointment", "long-title", "overnight", "fall-back", "instant"]),
  minutesFromStart: Schema.Finite,
  showOwner: Schema.Boolean,
  locale: Schema.String,
  timeZone: Schema.String,
});

/** A Today view caller that selects a fixture and supplies a deterministic clock. */
export const UpNextCardExample = Html.component({
  name: "UpNextCardExample",
  props: UpNextExampleProps,
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { event, minutesFromStart, showOwner, locale } = h.props;
    const occurrence = events[event];

    return h.main.style({ padding: "clamp(0.75rem, 3vw, 2rem)" }).children(
      UpNextCard(h, {
        occurrence,
        now: Date.parse(occurrence.startInstant) + minutesFromStart * 60_000,
        timeZone: h.props.timeZone,
        locale,
        owner: showOwner ? { name: "Robin Chen", colour: "#27634c" } : null,
      }),
    );
  },
});

/** A calendar appointment 18 minutes before it begins. */
export const upcomingCard = {
  event: "appointment",
  minutesFromStart: -18,
  showOwner: true,
  locale: "en-US",
  timeZone,
} satisfies typeof UpNextExampleProps.Type;

/** Workbench cases exercised by Storybook and browser tests. */
export const UpNextCardCases = Case.make(UpNextCardExample, {
  upcoming: { props: upcomingCard },
  ongoing: { props: { ...upcomingCard, minutesFromStart: 20 } },
  "long-title": { props: { ...upcomingCard, event: "long-title", showOwner: false } },
});
