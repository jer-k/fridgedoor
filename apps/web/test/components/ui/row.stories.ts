import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { gaps, rowAligns, rowJustifies } from "../../../src/components/ui/row.ts";
import {
  RowCases,
  RowExample,
  rowExampleProps,
  rowExamples,
  rowGapExample,
  RowShowcase,
} from "./row.cases.ts";

const RowStory = Html.component({
  name: "RowStory",
  props: Schema.Struct({
    ...rowExampleProps.fields,
    text: Schema.optional(rowExampleProps.fields.text),
    control: Schema.optional(rowExampleProps.fields.control),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return RowShowcase(h, {});

    const defaults = rowExamples.first.props;
    const { gallery: _, text = defaults.text, control = defaults.control, ...props } = h.props;

    return RowExample(h, { props: { ...props, text, control } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Row",
  component: componentStory(RowStory, { target: RowExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: fromCase(RowCases.first).args,
        "Default row": fromCase(RowCases.plain).args,
        "Grow last": fromCase(RowCases.last).args,
        "Wrap to another line": fromCase(RowCases.narrow).args,
        "Unbroken first child": fromCase(RowCases.longFirst).args,
        "Unbroken last child": fromCase(RowCases.longLast).args,
        "Long button label": fromCase(RowCases.longControl).args,
        "Long word without growth": fromCase(RowCases.longPlain).args,
        "Right to left": fromCase(RowCases.rtl).args,
        "Align center": fromCase(RowCases.center).args,
        "Align start": fromCase(RowCases.top).args,
        "Align baseline": fromCase(RowCases.baseline).args,
        "Space between": fromCase(RowCases.between).args,
        "Justify end": fromCase(RowCases.end).args,
        ...Object.fromEntries(gaps.map((gap) => [`Gap · ${gap}`, rowGapExample(gap).props])),
      },
    },
  },
  argTypes: {
    text: { control: "text", if: example },
    detail: { control: "text", if: example },
    control: { control: "text", if: example },
    gap: { control: "select", options: gaps, if: example },
    align: { control: "radio", options: rowAligns, if: example },
    justify: { control: "radio", options: rowJustifies, if: example },
    grow: { control: "radio", options: ["first", "last"], if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Row: StoryObj = {};
