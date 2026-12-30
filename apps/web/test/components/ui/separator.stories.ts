import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  SeparatorCases,
  SeparatorExample,
  separatorExampleProps,
  separatorExamples,
  SeparatorShowcase,
} from "./separator.cases.ts";

const labelled = fromCase(SeparatorCases.labelled);

const SeparatorStory = Html.component({
  name: "SeparatorStory",
  props: Schema.Struct({
    ...separatorExampleProps.fields,
    orientation: Schema.optional(separatorExampleProps.fields.orientation),
    between: Schema.optional(separatorExampleProps.fields.between),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return SeparatorShowcase(h, {});

    const defaults = separatorExamples.labelled.props;
    const { gallery: _, orientation, between, ...props } = h.props;

    return SeparatorExample(h, {
      props: {
        ...props,
        orientation: orientation ?? defaults.orientation,
        between: between ?? defaults.between,
      },
    });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Separator",
  component: componentStory(SeparatorStory, { target: SeparatorExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: labelled.args,
        "Between paragraphs": fromCase(SeparatorCases.paragraphs).args,
        "Inside a card": fromCase(SeparatorCases.card).args,
        "Between buttons": fromCase(SeparatorCases.buttons).args,
        "Between text": fromCase(SeparatorCases.texts).args,
        "With a label": labelled.args,
        "Long label": fromCase(SeparatorCases.long).args,
        "Unbroken label": fromCase(SeparatorCases.unbroken).args,
      },
    },
  },
  argTypes: {
    orientation: { control: "radio", options: ["horizontal", "vertical"], if: example },
    label: { control: "text", if: example },
    between: { control: "radio", options: ["text", "card", "buttons"], if: example },
    first: { control: "text", if: example },
    second: { control: "text", if: example },
    narrow: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Separator: StoryObj = {};
