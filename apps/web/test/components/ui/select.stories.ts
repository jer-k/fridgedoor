import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  SelectCases,
  SelectExample,
  selectExampleProps,
  selectExamples,
  SelectShowcase,
} from "./select.cases.ts";

const picked = fromCase(SelectCases.picked);

const SelectStory = Html.component({
  name: "SelectStory",
  props: Schema.Struct({
    ...selectExampleProps.fields,
    label: Schema.optional(selectExampleProps.fields.label),
    value: Schema.optional(selectExampleProps.fields.value),
    options: Schema.optional(selectExampleProps.fields.options),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return SelectShowcase(h, {});

    const defaults = selectExamples.picked.props;
    const { gallery: _, label, value, options, ...props } = h.props;

    return SelectExample(h, {
      props: {
        ...props,
        label: label ?? defaults.label,
        value: value === undefined ? defaults.value : value,
        options: options ?? defaults.options,
      },
    });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Select",
  component: componentStory(SelectStory, { target: SelectExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["value"])}:${String(args["layout"])}`,
      presets: {
        Gallery: gallery,
        Playground: picked.args,
        Picked: picked.args,
        "Nothing picked": fromCase(SelectCases.placeholder).args,
        "Reward details": fromCase(SelectCases.chooser).args,
        Hint: fromCase(SelectCases.hint).args,
        "Validation error": fromCase(SelectCases.invalid).args,
        Disabled: fromCase(SelectCases.disabled).args,
        "Optional owner": fromCase(SelectCases.optional).args,
        "Disabled option": fromCase(SelectCases.oneDisabled).args,
        "Disabled picked value": fromCase(SelectCases.disabledPicked).args,
        "Missing picked value": fromCase(SelectCases.gone).args,
        "Long labels": fromCase(SelectCases.long).args,
        "Unbroken word": fromCase(SelectCases.unbroken).args,
        "Right to left": fromCase(SelectCases.rtl).args,
        "Thirty options": fromCase(SelectCases.thirty).args,
        "No options": fromCase(SelectCases.empty).args,
        "Side by side": fromCase(SelectCases.pair).args,
        "In dialog": fromCase(SelectCases.dialog).args,
        "In sheet": fromCase(SelectCases.sheet).args,
        "Low in dialog": fromCase(SelectCases.low).args,
        "Screen edges": fromCase(SelectCases.edges).args,
        "Time zones": fromCase(SelectCases.timeZones).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    options: { control: "object", if: example },
    placeholder: { control: "text", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    optional: { control: "boolean", if: example },
    disabled: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    layout: {
      control: "select",
      options: ["pair", "dialog", "sheet", "low", "edges"],
      if: example,
    },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Select: StoryObj = {};
