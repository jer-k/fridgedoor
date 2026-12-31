import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  SwitchCases,
  SwitchExample,
  switchExampleProps,
  switchExamples,
  SwitchShowcase,
} from "./switch.cases.ts";

const SwitchStory = Html.component({
  name: "SwitchStory",
  props: Schema.Struct({
    ...switchExampleProps.fields,
    label: Schema.optional(Schema.String),
    checked: Schema.optional(Schema.Boolean),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return SwitchShowcase(h, {});

    const {
      gallery: _,
      label = switchExamples.on.props.label,
      checked = switchExamples.on.props.checked,
      ...props
    } = h.props;

    return SwitchExample(h, { props: { ...props, label, checked } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Switch",
  component: componentStory(SwitchStory, { target: SwitchExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => `${String(args["preset"])}:${String(args["checked"])}`,
      presets: {
        Gallery: gallery,
        Playground: fromCase(SwitchCases.on).args,
        Off: fromCase(SwitchCases.off).args,
        Hint: fromCase(SwitchCases.hint).args,
        Error: fromCase(SwitchCases.error).args,
        "On and disabled": fromCase(SwitchCases.disabledOn).args,
        "Off and disabled": fromCase(SwitchCases.disabledOff).args,
        "Refused update": fromCase(SwitchCases.refused).args,
        "Accessible label only": fromCase(SwitchCases.labelHidden).args,
        "Narrow container": fromCase(SwitchCases.narrow).args,
        "Long label at 320px": fromCase(SwitchCases.long).args,
        "Unbroken label at 320px": fromCase(SwitchCases.unbroken).args,
        "Right to left": fromCase(SwitchCases.rtl).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    checked: { control: "boolean", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    disabled: { control: "boolean", if: example },
    labelHidden: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    refuses: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Switch: StoryObj = {};
