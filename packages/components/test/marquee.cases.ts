import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Marquee, MarqueeProps } from "../src/marquee.ts";

const announcements = [
  "Library returns",
  "Garden club",
  "Weekend market",
  "Trail cleanup",
  "Open studio",
  "Bike workshop",
];

const props = {
  label: "Community notices",
  pauseLabel: "Pause scrolling",
  resumeLabel: "Resume scrolling",
  speed: 90,
};

const MarqueeExample = Html.component({
  name: "MarqueeExample",
  props: Schema.Struct({
    ...MarqueeProps.fields,
    short: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    Marquee(h, {
      props: h.props,
      view: (marquee) =>
        marquee
          .root(h.section)
          .style({ inlineSize: "360px", maxInlineSize: "100%", display: "grid", gap: "8px" })
          .children(
            marquee.toggle(h.button).style({ justifySelf: "start" }).children(marquee.toggleLabel),
            marquee.viewport(h.div).children(
              marquee
                .content(h.ul)
                .attr("role", "list")
                .style({
                  display: "flex",
                  flexWrap: "wrap",
                  gap: "8px",
                  listStyle: "none",
                  margin: "0",
                  padding: "0",
                })
                .children(
                  announcements.slice(0, h.props.short ? 2 : undefined).map((label) =>
                    h.li
                      .key(label)
                      .style({
                        boxSizing: "border-box",
                        flex: "0 0 auto",
                        padding: "12px",
                        whiteSpace: "nowrap",
                      })
                      .children(label),
                  ),
                ),
            ),
          ),
    }),
});

/** A synthetic notice strip with overflowing and fitting variations. */
export const MarqueeCases = Case.make(MarqueeExample, {
  notices: { props: { ...props, short: false } },
  fitting: { props: { ...props, short: true } },
});
