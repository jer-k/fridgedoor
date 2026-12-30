import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { FieldCases, FieldExample, fieldExampleProps, FieldShowcase } from "./field.cases.ts";

const FieldStory = Html.component({
  name: "FieldStory",
  props: Schema.Struct({
    ...fieldExampleProps.fields,
    fixture: Schema.optional(fieldExampleProps.fields.fixture),
    label: Schema.optional(fieldExampleProps.fields.label),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return FieldShowcase(h, {});

    const { gallery: _, fixture = "input", label = "Dinner name", ...props } = h.props;

    return FieldExample(h, { props: { ...props, fixture, label } });
  },
});

const gallery = { gallery: true };

const playground = fromCase(FieldCases.hint);

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Field",
  component: componentStory(FieldStory, { target: FieldExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: playground.args,
        Input: fromCase(FieldCases.input).args,
        Textarea: fromCase(FieldCases.textarea).args,
        "Shared guidance": fromCase(FieldCases.shared).args,
        "Checkbox group": fromCase(FieldCases.checkboxes).args,
        "Radio cards": fromCase(FieldCases.radios).args,
        Select: fromCase(FieldCases.select).args,
        Hint: fromCase(FieldCases.hint).args,
        Error: fromCase(FieldCases.error).args,
        "Marked invalid": fromCase(FieldCases.marked).args,
        "Hint and error": fromCase(FieldCases.hintAndError).args,
        Optional: fromCase(FieldCases.optional).args,
        Disabled: fromCase(FieldCases.disabled).args,
        "Hidden label": fromCase(FieldCases.labelHidden).args,
        Switch: fromCase(FieldCases.switch).args,
        Checkbox: fromCase(FieldCases.checkbox).args,
        "Stacked rows": fromCase(FieldCases.rows).args,
        "Side by side": fromCase(FieldCases.pair).args,
        "Long wrapping text": fromCase(FieldCases.long).args,
        "Unbroken text": fromCase(FieldCases.unbroken).args,
        "Long row": fromCase(FieldCases.longRow).args,
      },
    },
  },
  argTypes: {
    fixture: {
      control: "radio",
      options: [
        "input",
        "textarea",
        "shared",
        "checkboxes",
        "radios",
        "select",
        "switch",
        "checkbox",
      ],
      if: example,
    },
    label: { control: "text", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    invalid: { type: "boolean", control: "boolean", if: example },
    optional: { control: "boolean", if: example },
    disabled: { control: "boolean", if: example },
    labelHidden: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    pair: { control: "boolean", if: example },
    stacked: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
    embedded: { table: { disable: true } },
    initialName: { table: { disable: true } },
    initialCook: { table: { disable: true } },
    initialRepeat: { table: { disable: true } },
  },
};

export default meta;

export const Field: StoryObj = {};
