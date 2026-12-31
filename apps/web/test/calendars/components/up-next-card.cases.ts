import { Event, UtcValue } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DialogTrigger } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import {
  CalendarDetails,
  calendarDetailsId,
  eventDetails,
} from "#calendars/components/calendar-details";
import { Button } from "#components/ui/button";
import { chevronRight } from "#components/ui/icons/chevron-right";
import { UpNextCard, type UpNextOccurrence } from "#calendars/components/up-next-card";
import orchard from "../../../src/today/components/orchard-landscape.svg?url";
import "../../../src/today/components/today.css";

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

export const UpNextExampleProps = Schema.Struct({
  event: Schema.Literals(["appointment", "long-title", "overnight", "fall-back", "instant"]),
  minutesFromStart: Schema.Finite,
  illustrated: Schema.optional(Schema.Boolean),
  showAction: Schema.optional(Schema.Boolean),
  showOwner: Schema.Boolean,
  locale: Schema.String,
  timeZone: Schema.String,
});

const Message = UiSchema.TaggedEnum({ OpenedDetails: {}, ClosedDetails: {} });

/** A Today view caller that selects a fixture and supplies a deterministic clock. */
export const UpNextCardExample = Html.component({
  name: "UpNextCardExample",
  props: UpNextExampleProps,
  model: Schema.Struct({ open: Schema.Boolean }),
  message: Message,
}).make({
  init: () => ({ open: false }),
  update: {
    OpenedDetails: ($) => $.evolve({ open: true }),
    ClosedDetails: ($) => $.evolve({ open: false }),
  },
  view: (h, { open }) => {
    const { event, minutesFromStart, showOwner, locale, illustrated, showAction } = h.props;
    const occurrence = events[event];
    const owner = showOwner ? { name: "Robin Chen", colour: "#27634c" } : null;
    const triggerId = h.id("details");

    const card = UpNextCard(h, {
      occurrence,
      now: Date.parse(occurrence.startInstant) + minutesFromStart * 60_000,
      timeZone: h.props.timeZone,
      locale,
      owner,
      illustrated: illustrated ?? false,
      ...(showAction && {
        action: Button(h, {
          id: triggerId,
          iconOnly: true,
          label: "View event details",
          icon: chevronRight,
          part: (element) =>
            DialogTrigger(h, {
              element,
              props: { open, popupId: calendarDetailsId(h) },
              onPress: Message.OpenedDetails(),
            }),
        }),
      }),
    });

    return h.div.class("min-w-0").children(
      illustrated
        ? h.div.class("today-dashboard").children(
            h.div.class("today-hero").children(
              card,
              h.img.class("today-orchard").attrs({
                src: orchard,
                alt: "",
                "aria-hidden": "true",
                width: "480",
                height: "264",
              }),
            ),
          )
        : card,
      showAction &&
        CalendarDetails(
          h,
          open
            ? eventDetails(h, occurrence, locale, h.props.timeZone, {
                owner,
                calendarName: "Weekend",
              })
            : null,
          Message.ClosedDetails(),
          { triggerId },
        ),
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

export const UpNextCardCases = Case.make(UpNextCardExample, {
  upcoming: { props: upcomingCard },
  illustrated: { props: { ...upcomingCard, illustrated: true, showAction: true } },
  imminent: { props: { ...upcomingCard, minutesFromStart: -0.5 } },
  instant: { props: { ...upcomingCard, event: "instant", minutesFromStart: 0 } },
  ended: { props: { ...upcomingCard, minutesFromStart: 45 } },
  overnight: {
    props: { ...upcomingCard, event: "overnight", minutesFromStart: 5, showOwner: false },
  },
  "fall-back": { props: { ...upcomingCard, event: "fall-back", minutesFromStart: 15 } },
  ongoing: { props: { ...upcomingCard, minutesFromStart: 20 } },
  "long-title": { props: { ...upcomingCard, event: "long-title", showOwner: false } },
});
