import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  RadioCardsCases,
  RadioCardsShowcase,
  RadioCardsExample,
  exampleProps,
  radioCardsExamples,
} from "./radio-cards.cases.ts";

const three = fromCase(RadioCardsCases.three);

const RadioCardsStory = Html.component({
  name: "RadioCardsStory",
  props: Schema.Struct({
    ...exampleProps.fields,
    label: Schema.optional(exampleProps.fields.label),
    value: Schema.optional(exampleProps.fields.value),
    options: Schema.optional(exampleProps.fields.options),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return RadioCardsShowcase(h, {});

    const defaults = radioCardsExamples.three.props;

    const {
      gallery: _,
      label = defaults.label,
      value = defaults.value,
      options = defaults.options,
      ...props
    } = h.props;

    return RadioCardsExample(h, { props: { ...props, label, value, options } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Radio Cards",
  component: componentStory(RadioCardsStory, { target: RadioCardsExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: three.args,
        "Two choices": fromCase(RadioCardsCases.two).args,
        "Labels only": fromCase(RadioCardsCases.plain).args,
        "With icons": fromCase(RadioCardsCases.icons).args,
        "Inside a card": fromCase(RadioCardsCases.card).args,
        "No selection": fromCase(RadioCardsCases.unpicked).args,
        "One disabled option": fromCase(RadioCardsCases.oneDisabled).args,
        "Disabled group": fromCase(RadioCardsCases.disabled).args,
        "Validation error": fromCase(RadioCardsCases.invalid).args,
        "Long labels": fromCase(RadioCardsCases.long).args,
        "Unbroken text": fromCase(RadioCardsCases.unbroken).args,
        "Six choices": fromCase(RadioCardsCases.six).args,
        "Mixed scripts": fromCase(RadioCardsCases.people).args,
        "Refused update": fromCase(RadioCardsCases.refused).args,
        "Right to left": fromCase(RadioCardsCases.rtl).args,
      },
    },
  },
  argTypes: {
    gallery: { table: { disable: true } },
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    options: { control: "object", if: example },
    hint: { control: "text", if: example },
    error: { control: "text", if: example },
    disabled: { type: "boolean", control: "boolean", if: example },
    refuses: { control: "text", if: example },
    narrow: { type: "boolean", control: "boolean", if: example },
    inCard: { type: "boolean", control: "boolean", if: example },
    rtl: { type: "boolean", control: "boolean", if: example },
  },
};

export default meta;

export const RadioCards: StoryObj = {};
