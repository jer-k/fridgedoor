import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  iconExampleProps,
  IconCases,
  IconExample,
  iconExamples,
  IconGallery,
} from "./icon.cases.ts";
import { iconGlyphs } from "./icons.ts";

const IconStory = Html.component({
  name: "IconStory",
  props: Schema.Struct({
    ...iconExampleProps.fields,
    glyph: Schema.optional(iconExampleProps.fields.glyph),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return IconGallery(h, {});

    const { gallery: _, glyph = iconExamples.playground.props.glyph, ...props } = h.props;

    return IconExample(h, { props: { ...props, glyph } });
  },
});

const base = fromCase(IconCases.playground);

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Icon",
  component: componentStory(IconStory, { target: IconExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: base.args,
        "Decorative with text": fromCase(IconCases.decorative).args,
        "Standalone labelled": fromCase(IconCases.labelled).args,
        "Default size (1.2em)": fromCase(IconCases.defaultSize).args,
        "Numeric size (1.75em)": fromCase(IconCases.numericSize).args,
        "Control size": fromCase(IconCases.controlSize).args,
      },
    },
  },
  argTypes: {
    glyph: { control: "select", options: [...iconGlyphs.keys()], if: example },
    size: {
      control: "select",
      options: ["default", 1, 1.2, 1.5, 1.75, 2, "control"],
      if: example,
    },
    label: { control: "text", if: example },
    usage: { control: "radio", options: ["decorative", "standalone"], if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Icon: StoryObj = {};
