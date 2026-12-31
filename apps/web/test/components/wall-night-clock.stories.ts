import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import { NightClockCases as cases, NightClockExample } from "./wall-night-clock.cases.ts";

const examples = {
  "Clock only": fromCase(cases.clock).args,
  "One finished timer": fromCase(cases.one).args,
  "Several finished timers": fromCase(cases.several).args,
};

const NightClockStory = Html.component({
  name: "NightClockStory",
  props: Schema.Struct({
    gallery: Schema.optionalKey(Schema.Boolean),
    finished: Schema.optionalKey(Schema.Int),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (!h.props.gallery)
      return h.div
        .class("mx-auto max-w-[56rem] min-w-0")
        .children(NightClockExample(h, { props: { finished: h.props.finished ?? 0 } }));

    return h.div
      .class(
        "mx-auto grid max-w-[96rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, props]) =>
          h.section
            .key(title)
            .class("grid min-w-0 grid-cols-1 gap-3")
            .attr("aria-label", title)
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              NightClockExample(h, { key: title, props }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const meta: Meta = {
  title: "App/Components/Wall Night Clock",
  component: componentStory(NightClockStory, { target: NightClockExample }),
  args: gallery,
  parameters: {
    styleLayers: false,
    controls: { include: ["preset", "finished"] },
    effect: { presets: { Gallery: gallery, ...examples }, key: (args) => JSON.stringify(args) },
  },
  argTypes: {
    finished: {
      name: "Finished timers",
      control: { type: "range", min: 0, max: 10, step: 1 },
      if: { arg: "preset", neq: "Gallery" },
    },
  },
};

export default meta;

export const WallNightClock: StoryObj = {};
