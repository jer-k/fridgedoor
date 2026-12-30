import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  NumberInputCases,
  NumberInputExample,
  numberInputExampleProps,
  NumberInputShowcase,
} from "./number-input.cases.ts";

const NumberInputStory = Html.component({
  name: "NumberInputStory",
  props: Schema.Struct({
    ...numberInputExampleProps.fields,
    label: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return NumberInputShowcase(h, {});

    const { gallery: _, label, ...props } = h.props;

    return NumberInputExample(h, { props: { ...props, label: label ?? "Minutes" } });
  },
});

const gallery = { gallery: true };

const filled = fromCase(NumberInputCases.filled);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Number Input",
  component: componentStory(NumberInputStory, { target: NumberInputExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["value"])}:${String(args["form"])}`,
      presets: {
        Gallery: gallery,
        Playground: filled.args,
        Filled: filled.args,
        Empty: fromCase(NumberInputCases.empty).args,
        Hint: fromCase(NumberInputCases.hint).args,
        Error: fromCase(NumberInputCases.error).args,
        Disabled: fromCase(NumberInputCases.disabled).args,
        Optional: fromCase(NumberInputCases.optional).args,
        "At minimum": fromCase(NumberInputCases.atMinimum).args,
        "At maximum": fromCase(NumberInputCases.atMaximum).args,
        "Five-second steps": fromCase(NumberInputCases.stepped).args,
        "Maximum star cost": fromCase(NumberInputCases.large).args,
        "Minutes and seconds": fromCase(NumberInputCases.pair).args,
        Form: fromCase(NumberInputCases.form).args,
        "Disabled after save": fromCase(NumberInputCases.lockedOnSave).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "number", if: example },
    min: { control: "number", if: example },
    max: { control: "number", if: example },
    step: { control: "number", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    optional: { control: "boolean", if: example },
    disabled: { control: "boolean", if: example },
    required: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    pair: { control: "boolean", if: example },
    form: { control: "boolean", if: example },
    locksOnSave: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const NumberInput: StoryObj = {};
