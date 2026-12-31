import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { headingLevels, headingSizes } from "../../../src/components/ui/heading.ts";
import {
  HeadingCases,
  HeadingExample,
  headingExamples,
  headingExampleProps,
  HeadingShowcase,
} from "./heading.cases.ts";

const base = fromCase(HeadingCases.plain);

const HeadingStory = Html.component({
  name: "HeadingStory",
  props: Schema.Struct({
    ...headingExampleProps.fields,
    text: Schema.optional(headingExampleProps.fields.text),
    level: Schema.optional(headingExampleProps.fields.level),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return HeadingShowcase(h, {});

    const {
      gallery: _,
      level = headingExamples.plain.props.level,
      text = headingExamples.plain.props.text,
      ...props
    } = h.props;

    return HeadingExample(h, { props: { ...props, level, text } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Heading",
  component: componentStory(HeadingStory, { target: HeadingExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: base.args,
        "Heading (default)": base.args,
        Subtitle: fromCase(HeadingCases.subtitle).args,
        Focusable: fromCase(HeadingCases.focusable).args,
        "Level 2": fromCase(HeadingCases.level2).args,
        "Level 3": fromCase(HeadingCases.level3).args,
        "Level 4": fromCase(HeadingCases.level4).args,
        "Level 5": fromCase(HeadingCases.level5).args,
        "Level 6": fromCase(HeadingCases.deepest).args,
        "Long wrapping": fromCase(HeadingCases.wrapping).args,
        "Unbroken text": fromCase(HeadingCases.long).args,
        "Right to left": fromCase(HeadingCases.rtl).args,
      },
    },
  },
  argTypes: {
    text: { control: "text", if: example },
    level: { control: "select", options: headingLevels, if: example },
    size: { control: "radio", options: headingSizes, if: example },
    id: { control: "text", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Heading: StoryObj = {};
