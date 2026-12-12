import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { EventChip } from "../../src/components/event-chip.ts";

const props = Schema.Struct({
  title: Schema.String,
  time: Schema.optionalKey(Schema.String),
  colour: Schema.optionalKey(Schema.String),
  marker: Schema.optionalKey(Schema.Boolean),
  inButton: Schema.Boolean,
  buttonLabel: Schema.optionalKey(Schema.String),
});

/** Shows how a date's list or native event button can render the same chip. */
export const EventChipExample = Html.component({
  name: "EventChipExample",
  props,
  model: Schema.Boolean,
  message: Schema.Literal("ClickedEvent"),
}).make({
  init: () => false,
  update: () => true,
  view: (h, opened) => {
    const { inButton, buttonLabel, ...event } = h.props;

    return h.div
      .style({
        padding: "var(--fd-orchard-gap)",
        maxInlineSize: "18rem",
        color: "var(--fd-orchard-ink)",
        font: "var(--fd-orchard-text-size) / 1.35 var(--fd-orchard-font)",
      })
      .children(
        inButton
          ? h.button
              .class("editor-button")
              .attrs({ type: "button", "aria-label": buttonLabel })
              .style({
                display: "flex",
                alignItems: "center",
                inlineSize: "100%",
                minBlockSize: "var(--fd-orchard-target-size)",
              })
              .on("click", "ClickedEvent")
              .children(EventChip(h, event))
          : h.ul.children(h.li.children(EventChip(h, event))),
        opened && h.output("Event opened"),
      );
  },
});

const longTitle = "Community garden volunteer orientation and greenhouse tour";

/** Synthetic events for visual and interaction coverage. */
export const eventChipFixtures = {
  timed: { title: "Music lesson", time: "4:30 PM", colour: "#6756a6", inButton: true },
  allDay: { title: "School holiday", marker: true, inButton: false },
  long: {
    title: longTitle,
    time: "9:15 AM",
    colour: "#30725b",
    inButton: true,
    buttonLabel: `${longTitle}, 9:15 AM, Saturday, June 6`,
  },
} satisfies Record<string, typeof props.Type>;

/** Workbench presets for embedded and standalone chips. */
export const EventChipCases = Case.make(EventChipExample, {
  timed: { props: eventChipFixtures.timed },
  "all-day": { props: eventChipFixtures.allDay },
  "long-title": { props: eventChipFixtures.long },
});
