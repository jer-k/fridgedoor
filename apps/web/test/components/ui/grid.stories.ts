import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { gaps, gridMinColumns } from "../../../src/components/ui/grid.ts";
import {
  gapSample,
  gridExamples,
  GridCases,
  GridExample,
  gridExampleProps,
  GridShowcase,
} from "./grid.cases.ts";

const GridStory = Html.component({
  name: "GridStory",
  props: Schema.Struct({
    ...gridExampleProps.fields,
    items: Schema.optional(gridExampleProps.fields.items),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return GridShowcase(h, {});

    const { gallery: _, items = gridExamples.medium.props.items, ...props } = h.props;

    return GridExample(h, { props: { ...props, items } });
  },
});

const base = fromCase(GridCases.medium);

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Grid",
  component: componentStory(GridStory, { target: GridExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: base.args,
        Narrow: fromCase(GridCases.narrow).args,
        Medium: fromCase(GridCases.medium).args,
        Wide: fromCase(GridCases.wide).args,
        "One item": fromCase(GridCases.single).args,
        "Incomplete row": fromCase(GridCases.incomplete).args,
        "Long content": fromCase(GridCases.longFitted).args,
        "Right to left": fromCase(GridCases.rtl).args,
        ...Object.fromEntries(gaps.map((gap) => [`Gap · ${gap}`, gapSample(gap).props])),
      },
    },
  },
  argTypes: {
    minColumn: { control: "radio", options: gridMinColumns, if: example },
    gap: { control: "select", options: gaps, if: example },
    items: { control: "object", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Grid: StoryObj = {};
