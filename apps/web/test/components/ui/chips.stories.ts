import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { ChipsCases, ChipsExample, chipsExampleProps, ChipsShowcase } from "./chips.cases.ts";

const ChipsStory = Html.component({
  name: "ChipsStory",
  props: Schema.Struct({
    ...chipsExampleProps.fields,
    label: Schema.optional(Schema.String),
    values: Schema.optional(Schema.Array(Schema.String)),
    set: Schema.Literals(["gallery", ...chipsExampleProps.fields.set.literals]),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    const { set, label, values, ...props } = h.props;

    return set === "gallery"
      ? ChipsShowcase(h, {})
      : ChipsExample(h, {
          props: { ...props, set, label: label ?? "", values: values ?? [] },
        });
  },
});

const gallery = { set: "gallery" };

const weekdays = fromCase(ChipsCases.weekdays);

const example = { arg: "set", neq: "gallery" };

const meta: Meta = {
  title: "App/Components/UI/Chips",
  component: componentStory(ChipsStory, { target: ChipsExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${JSON.stringify(args["values"])}`,
      presets: {
        Gallery: gallery,
        Playground: { ...weekdays.args, narrow: false },
        "Narrow weekdays": weekdays.args,
        "Single choice": fromCase(ChipsCases.parts).args,
        Icons: fromCase(ChipsCases.icons).args,
        Avatar: fromCase(ChipsCases.person).args,
        "Multiple avatars": fromCase(ChipsCases.persons).args,
        "Color dots": fromCase(ChipsCases.dots).args,
        "Disabled color dots": fromCase(ChipsCases.dotsDisabled).args,
        "Accessible emoji": fromCase(ChipsCases.emoji).args,
        "Nothing selected": fromCase(ChipsCases.nothing).args,
        "One choice disabled": fromCase(ChipsCases.oneDisabled).args,
        "All choices disabled": fromCase(ChipsCases.allDisabled).args,
        Invalid: fromCase(ChipsCases.invalid).args,
        "Many choices": fromCase(ChipsCases.twelve).args,
        "Long names": fromCase(ChipsCases.names).args,
        "Refused update": fromCase(ChipsCases.refused).args,
        "Right to left": fromCase(ChipsCases.rtl).args,
        "Filtering a list": fromCase(ChipsCases.filter).args,
      },
    },
  },
  argTypes: {
    set: { table: { disable: true } },
    label: { control: "text", if: example },
    values: { control: "object", if: example },
    multiple: { control: "boolean", if: example },
    list: { control: "boolean", if: example },
    error: { control: "text", if: example },
    disabled: { control: "boolean", if: example },
    disabledValue: { control: "text", if: example },
    refuses: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    embedded: { table: { disable: true } },
    quiet: { table: { disable: true } },
  },
};

export default meta;

export const Chips: StoryObj = {};
