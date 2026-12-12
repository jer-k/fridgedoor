import { Schema } from "effect";
import type { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { FlipClock, FlipClockProps } from "../src/flip-clock.ts";

/** Consumer markup shared by the workbench, story, and tests. */
export function FlipClockMarkup<M>(
  h: Html.Tags<M>,
  clock: Component.Headless.Parts<typeof FlipClock>,
) {
  return clock
    .root(h.div)
    .style({ fontSize: "clamp(2rem, 9vw, 6rem)", padding: "1rem" })
    .children(
      clock.segments.map(({ key, part, type, value }) =>
        part(h.span.key(key)).children(
          type === "digit" ? clock.value(h.span).children(value) : value,
        ),
      ),
    );
}

const FlipClockExample = Html.component({
  name: "FlipClockExample",
  props: FlipClockProps,
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => FlipClock(h, { props: h.props, view: (clock) => FlipClockMarkup(h, clock) }),
});

/** Workbench configurations for a device clock and clocks with explicit time zones. */
export const FlipClockCases = Case.make(FlipClockExample, {
  local: { props: { label: "Local time" } },
  utc: {
    props: {
      label: "UTC time",
      locale: "en-GB",
      timeZone: "UTC",
      hour12: false,
      showSeconds: true,
    },
  },
  pacific: {
    props: {
      label: "Pacific time",
      locale: "en-US",
      timeZone: "America/Los_Angeles",
      hour12: true,
    },
  },
});
