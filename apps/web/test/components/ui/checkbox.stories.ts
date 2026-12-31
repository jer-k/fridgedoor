import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  CheckboxCases,
  CheckboxExample,
  checkboxExampleProps,
  CheckboxShowcase,
} from "./checkbox.cases.ts";

const CheckboxStory = Html.component({
  name: "CheckboxStory",
  props: Schema.Struct({
    ...checkboxExampleProps.fields,
    label: Schema.optional(Schema.String),
    fixture: Schema.Literals(["gallery", ...checkboxExampleProps.fields.fixture.literals]),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { fixture, label, ...props } = h.props;

    return fixture === "gallery"
      ? CheckboxShowcase(h, {})
      : CheckboxExample(h, { props: { ...props, fixture, label: label ?? "" } });
  },
});

const gallery = { fixture: "gallery" };

const setting = fromCase(CheckboxCases.setting);

const example = { arg: "fixture", neq: "gallery" };

const weekdays = { arg: "fixture", eq: "weekdays" };

const meta: Meta = {
  title: "App/Components/UI/Checkbox",
  component: componentStory(CheckboxStory, { target: CheckboxExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["checked"])}`,
      presets: {
        Gallery: gallery,
        Playground: setting.args,
        Checked: fromCase(CheckboxCases.ticked).args,
        Hint: fromCase(CheckboxCases.hint).args,
        Error: fromCase(CheckboxCases.error).args,
        "Checked with error": fromCase(CheckboxCases.tickedError).args,
        Disabled: fromCase(CheckboxCases.disabled).args,
        "Checked and disabled": fromCase(CheckboxCases.tickedDisabled).args,
        "Refused update": fromCase(CheckboxCases.refused).args,
        "Accessible label only": fromCase(CheckboxCases.alone).args,
        "Disabled label only": fromCase(CheckboxCases.aloneDisabled).args,
        "Choice group": fromCase(CheckboxCases.weekdays).args,
        "Choice group error": fromCase(CheckboxCases.weekdaysError).args,
        "Disabled group": fromCase(CheckboxCases.weekdaysDisabled).args,
        "One disabled choice": fromCase(CheckboxCases.oneDisabled).args,
        "Inline layout": fromCase(CheckboxCases.activitiesInline).args,
        "Stacked layout": fromCase(CheckboxCases.activitiesStacked).args,
        "Long choices": fromCase(CheckboxCases.errands).args,
        "Refused group update": fromCase(CheckboxCases.refusedDays).args,
        "Interactive rows": fromCase(CheckboxCases.choresNarrow).args,
        "Rows with refused updates": fromCase(CheckboxCases.choresRefused).args,
        "Long text": fromCase(CheckboxCases.long).args,
        "Right to left": fromCase(CheckboxCases.rtl).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    checked: { control: "boolean", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    disabled: { control: "boolean", if: example },
    disabledChoice: {
      control: "select",
      options: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
      if: weekdays,
    },
    layout: {
      control: "radio",
      options: ["inline", "stacked"],
      if: { arg: "layout", exists: true },
    },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    refuses: { control: "boolean", if: example },
    fixture: { table: { disable: true } },
    embedded: { table: { disable: true } },
  },
};

export default meta;

export const Checkbox: StoryObj = {};
