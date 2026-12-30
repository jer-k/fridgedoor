import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { skeletonKinds } from "../../../src/components/ui/skeleton.ts";
import {
  SkeletonCases,
  SkeletonExample,
  skeletonExampleProps,
  skeletonExamples,
  SkeletonShowcase,
} from "./skeleton.cases.ts";

const rows = fromCase(SkeletonCases.card);

const SkeletonStory = Html.component({
  name: "SkeletonStory",
  props: Schema.Struct({
    ...skeletonExampleProps.fields,
    label: Schema.optional(skeletonExampleProps.fields.label),
    kind: Schema.optional(skeletonExampleProps.fields.kind),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return SkeletonShowcase(h, {});

    const defaults = skeletonExamples.card.props;
    const { gallery: _, label = defaults.label, kind = defaults.kind, ...props } = h.props;

    return SkeletonExample(h, { props: { ...props, label, kind } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Skeleton",
  component: componentStory(SkeletonStory, { target: SkeletonExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: rows.args,
        "Text lines": fromCase(SkeletonCases.text).args,
        "List rows": fromCase(SkeletonCases.rows).args,
        Block: fromCase(SkeletonCases.block).args,
        "One text line": fromCase(SkeletonCases.oneLine).args,
        "One list row": fromCase(SkeletonCases.oneRow).args,
        "Twelve list rows": fromCase(SkeletonCases.manyRows).args,
        "List rows in a card": rows.args,
        "List rows in a 320px card": fromCase(SkeletonCases.narrow).args,
        "Swap to loaded rows": fromCase(SkeletonCases.swapRows).args,
        "Swap to loaded text": fromCase(SkeletonCases.swapText).args,
        "Swap to loaded block": fromCase(SkeletonCases.swapBlock).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    kind: { control: "radio", options: skeletonKinds, if: example },
    count: { control: { type: "number", min: 1, max: 20 }, if: example },
    card: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    swaps: { control: "boolean", if: example },
    embedded: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Skeleton: StoryObj = {};
