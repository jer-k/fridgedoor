import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Heading } from "#components/ui/heading";
import {
  ChoreProgressCardCases,
  ChoreProgressCardExample,
  choreProgressCardExampleProps,
} from "./chore-progress-card.cases.ts";

const examples = {
  "Mixed chores": fromCase(ChoreProgressCardCases.mixed).args,
  "Wall with long titles": fromCase(ChoreProgressCardCases["wall-long"]).args,
  "Saving a chore": fromCase(ChoreProgressCardCases.saving).args,
  "Read-only with feedback": fromCase(ChoreProgressCardCases["read-only"]).args,
  "All done": fromCase(ChoreProgressCardCases.done).args,
  Empty: fromCase(ChoreProgressCardCases.empty).args,
};

const ChoreProgressCardStory = Html.component({
  name: "ChoreProgressCardStory",
  props: Schema.Struct({
    sample: Schema.optional(choreProgressCardExampleProps.fields.sample),
    density: choreProgressCardExampleProps.fields.density,
    gallery: Schema.optional(Schema.Boolean),
    readingDistance: Schema.Literals(["standard", "wall"]),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { gallery, sample = "mixed", readingDistance } = h.props;

    const story = {
      inStory: true,
      ...((readingDistance === "wall" || h.props.density === "wall") && {
        density: "wall" as const,
      }),
    };

    if (!gallery)
      return ChoreProgressCardExample(h, {
        props: { ...story, sample },
      });

    return h.div
      .class(
        "mx-auto grid w-full max-w-[93rem] min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,26rem),1fr))] items-start gap-6",
      )
      .children(
        Object.entries(examples).map(([title, props]) =>
          h.section
            .key(title)
            .class("grid w-full max-w-120 min-w-0 grid-cols-1 gap-3 justify-self-center")
            .children(
              Heading(h, { level: 2, size: "subtitle", children: [title] }),
              ChoreProgressCardExample(h, {
                key: title,
                props: { ...story, ...props, accessibleLabel: title },
              }),
            ),
        ),
      );
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/Chore Progress Card",
  component: componentStory(ChoreProgressCardStory, { target: ChoreProgressCardExample }),
  args: gallery,
  parameters: {
    controls: { include: ["preset", "sample", "density"] },
    effect: {
      globalArgs: { readingDistance: "density" },
      key: (args) => JSON.stringify([args["preset"], args["sample"], args["density"]]),
      presets: { Gallery: gallery, ...examples },
    },
  },
  argTypes: {
    sample: {
      name: "Chores",
      control: "select",
      options: choreProgressCardExampleProps.fields.sample.literals,
      if: example,
    },
    density: {
      control: "inline-radio",
      options: ["inherit", "wall"],
      mapping: { inherit: undefined },
      if: example,
    },
    gallery: { table: { disable: true } },
    accessibleLabel: { table: { disable: true } },
    inStory: { table: { disable: true } },
  },
};

export default meta;

export const ChoreProgressCard: StoryObj = {};
