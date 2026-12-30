import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  TextareaCases,
  TextareaExample,
  textareaExampleProps,
  textareaExamples,
  TextareaShowcase,
} from "./textarea.cases.ts";

const filled = fromCase(TextareaCases.hint);

const presets = {
  Gallery: {},
  Playground: filled.args,
  Empty: fromCase(TextareaCases.empty).args,
  Filled: fromCase(TextareaCases.filled).args,
  Hint: filled.args,
  Error: fromCase(TextareaCases.error).args,
  Disabled: fromCase(TextareaCases.disabled).args,
  "Read only": fromCase(TextareaCases.readOnly).args,
  Optional: fromCase(TextareaCases.optional).args,
  Required: fromCase(TextareaCases.required).args,
  "Max length": fromCase(TextareaCases.limited).args,
  "One row": fromCase(TextareaCases.oneRow).args,
  Grown: fromCase(TextareaCases.grown).args,
  "Long method": fromCase(TextareaCases.long).args,
  "Pasted list": fromCase(TextareaCases.pasted).args,
  "Unbroken value": fromCase(TextareaCases.unbroken).args,
  "Right to left": fromCase(TextareaCases.rightToLeft).args,
  "Paired fields": fromCase(TextareaCases.pair).args,
  "In a dialog": fromCase(TextareaCases.dialog).args,
};

const TextareaStory = Html.component({
  name: "TextareaStory",
  props: Schema.Struct({
    ...textareaExampleProps.fields,
    label: Schema.optional(Schema.String),
    preset: Schema.Literals(Object.keys(presets)),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.preset === "Gallery") return TextareaShowcase(h, {});

    const { preset: _, label = textareaExamples.empty.props.label, ...props } = h.props;

    return TextareaExample(h, { props: { ...props, label } });
  },
});

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Textarea",
  component: componentStory(TextareaStory, { target: TextareaExample }),
  args: { preset: "Gallery" },
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["value"])}`,
      presets,
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    placeholder: { control: "text", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    optional: { control: "boolean", if: example },
    disabled: { control: "boolean", if: example },
    readOnly: { control: "boolean", if: example },
    required: { control: "boolean", if: example },
    maxLength: { control: "number", if: example },
    rows: { control: "number", if: example },
    narrow: { control: "boolean", if: example },
    pair: { control: "boolean", if: example },
    dialog: { control: "boolean", if: example },
  },
};

export default meta;

export const Textarea: StoryObj = {};
