import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { inputKinds } from "../../../src/components/ui/input.ts";
import { InputCases, InputExample, inputExampleProps, InputShowcase } from "./input.cases.ts";

const InputStory = Html.component({
  name: "InputStory",
  props: Schema.Struct({
    ...inputExampleProps.fields,
    label: Schema.optional(Schema.String),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return InputShowcase(h, {});

    const { gallery: _, label, ...props } = h.props;

    return InputExample(h, { props: { ...props, label: label ?? "Dinner name" } });
  },
});

const gallery = { gallery: true };

const filled = fromCase(InputCases.filled);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Input",
  component: componentStory(InputStory, { target: InputExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) =>
        `${String(args["preset"])}:${String(args["value"])}:${String(args["formOnly"])}`,
      presets: {
        Gallery: gallery,
        Playground: filled.args,
        Empty: fromCase(InputCases.empty).args,
        Filled: filled.args,
        Hint: fromCase(InputCases.hint).args,
        Error: fromCase(InputCases.error).args,
        Required: fromCase(InputCases.required).args,
        "Max length": fromCase(InputCases.maxLength).args,
        Optional: fromCase(InputCases.optional).args,
        Disabled: fromCase(InputCases.disabled).args,
        "Disabled filled": fromCase(InputCases.disabledFilled).args,
        "Read only": fromCase(InputCases.readOnly).args,
        "Hidden label": fromCase(InputCases.labelHidden).args,
        "Read on submit": fromCase(InputCases.formOnly).args,
        Saving: fromCase(InputCases.saving).args,
        Search: fromCase(InputCases.search).args,
        "Filled search": fromCase(InputCases.searchFilled).args,
        Email: fromCase(InputCases.email).args,
        URL: fromCase(InputCases.url).args,
        Password: fromCase(InputCases.password).args,
        Numeric: fromCase(InputCases.numeric).args,
        Decimal: fromCase(InputCases.decimal).args,
        "Negative amount": fromCase(InputCases.negative).args,
        "Done keyboard": fromCase(InputCases.keyboardDone).args,
        "Next keyboard": fromCase(InputCases.keyboardNext).args,
        "Search keyboard": fromCase(InputCases.keyboardSearch).args,
        "Send keyboard": fromCase(InputCases.keyboardSend).args,
        "Long text": fromCase(InputCases.long).args,
        "Unbroken text": fromCase(InputCases.unbroken).args,
        "Right to left": fromCase(InputCases.rightToLeft).args,
        "Side by side": fromCase(InputCases.pair).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    kind: {
      control: "radio",
      options: inputKinds,
      description: "Choose numeric for whole numbers or decimal for amounts with a fraction.",
      if: example,
    },
    placeholder: { control: "text", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    formOnly: {
      type: "boolean",
      control: "boolean",
      description: "Try a sample code held by the browser. Ignores the value and kind controls.",
      if: example,
    },
    optional: { control: "boolean", if: example },
    disabled: { type: "boolean", control: "boolean", if: example },
    required: { control: "boolean", if: example },
    readOnly: { control: "boolean", if: example },
    labelHidden: { control: "boolean", if: example },
    maxLength: { control: "number", if: example },
    enterKey: {
      control: "select",
      options: ["done", "next", "search", "send"],
      if: example,
    },
    save: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    pair: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Input: StoryObj = {};
