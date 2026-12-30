import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { gaps } from "../../../src/components/ui/stack.ts";
import {
  StackCases,
  StackExample,
  stackExampleProps,
  stackExamples,
  stackGapExample,
  StackShowcase,
} from "./stack.cases.ts";

const StackStory = Html.component({
  name: "StackStory",
  props: Schema.Struct({
    ...stackExampleProps.fields,
    items: Schema.optional(stackExampleProps.fields.items),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return StackShowcase(h, {});

    const { gallery: _, items = stackExamples.plain.props.items, ...props } = h.props;

    return StackExample(h, { props: { ...props, items } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Stack",
  component: componentStory(StackStory, { target: StackExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: fromCase(StackCases.plain).args,
        List: fromCase(StackCases.list).args,
        Form: fromCase(StackCases.form).args,
        "Named section": fromCase(StackCases.section).args,
        "Long text at 320px": fromCase(StackCases.long).args,
        "Right to left": fromCase(StackCases.rtl).args,
        ...Object.fromEntries(gaps.map((gap) => [`Gap · ${gap}`, stackGapExample(gap).props])),
      },
    },
  },
  argTypes: {
    gap: { control: "select", options: gaps, if: example },
    as: { control: "radio", options: ["div", "list", "form", "section"], if: example },
    items: { control: "object", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    embedded: { table: { disable: true } },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Stack: StoryObj = {};
