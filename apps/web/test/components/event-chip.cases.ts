import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { EventChip } from "../../src/components/event-chip.ts";

export const eventChipExampleProps = Schema.Struct({
  title: Schema.String,
  time: Schema.optionalKey(Schema.String),
  colour: Schema.optionalKey(Schema.String),
  marker: Schema.optionalKey(Schema.Boolean),
  inButton: Schema.Boolean,
  buttonLabel: Schema.optionalKey(Schema.String),
  direction: Schema.Literals(["ltr", "rtl"]),
  inStory: Schema.optionalKey(Schema.Boolean),
});

/** Shows how a date's list or native event button can render the same chip. */
export const EventChipExample = Html.component({
  name: "EventChipExample",
  props: eventChipExampleProps,
  model: Schema.Boolean,
  message: Schema.Literal("ClickedEvent"),
}).make({
  init: () => false,
  update: () => true,
  view: (h, opened) => {
    const { inButton, buttonLabel, direction, inStory, ...event } = h.props;

    return h.div
      .attr("dir", direction)
      .class(
        "grid w-full max-w-72 min-w-0 gap-2 font-sans text-body text-ink",
        !inStory && "p-(--fd-orchard-gap)",
      )
      .children(
        inButton
          ? h.button
              .class(
                "m-0 box-border flex min-h-target w-full min-w-0 items-center rounded-control border border-control bg-surface px-3 py-0 text-start font-sans text-body text-ink touch-manipulation focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-focus",
              )
              .attrs({ type: "button", "aria-label": buttonLabel })
              .on("click", "ClickedEvent")
              .children(EventChip(h, event))
          : h.ul.class("m-0 list-none p-0").children(h.li.children(EventChip(h, event))),
        opened && h.output.class("text-caption text-muted").children("Event opened"),
      );
  },
});

const longTitle = "Community garden volunteer orientation and greenhouse tour";

export const eventChipFixtures = {
  timed: {
    title: "Music lesson",
    time: "4:30 PM",
    colour: "#6756a6",
    inButton: true,
    direction: "ltr",
  },
  allDay: { title: "School holiday", marker: true, inButton: false, direction: "ltr" },
  long: {
    title: longTitle,
    time: "9:15 AM",
    colour: "#30725b",
    inButton: true,
    buttonLabel: `${longTitle}, 9:15 AM, Saturday, June 6`,
    direction: "ltr",
  },
  noMarker: {
    title: "School assembly",
    time: "10:00 AM",
    marker: false,
    inButton: true,
    direction: "ltr",
  },
  rtl: {
    title: "موعد طبيب الأسنان",
    time: "٤:٣٠ م",
    colour: "#ba5c46",
    inButton: true,
    direction: "rtl",
  },
} satisfies Record<string, typeof eventChipExampleProps.Type>;

export const EventChipCases = Case.make(EventChipExample, {
  timed: { props: eventChipFixtures.timed },
  "all-day": { props: eventChipFixtures.allDay },
  "long-title": { props: eventChipFixtures.long },
  "no-marker": { props: eventChipFixtures.noMarker },
  rtl: { props: eventChipFixtures.rtl },
});
