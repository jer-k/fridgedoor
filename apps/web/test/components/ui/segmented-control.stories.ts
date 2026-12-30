import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  SegmentedControlCases,
  SegmentedControlExample,
  segmentedControlExampleProps,
  segmentedControlExamples,
  SegmentedControlShowcase,
} from "./segmented-control.cases.ts";

const SegmentedControlStory = Html.component({
  name: "SegmentedControlStory",
  props: Schema.Struct({
    ...segmentedControlExampleProps.fields,
    label: Schema.optional(segmentedControlExampleProps.fields.label),
    value: Schema.optional(segmentedControlExampleProps.fields.value),
    options: Schema.optional(segmentedControlExampleProps.fields.options),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return SegmentedControlShowcase(h, {});

    const defaults = segmentedControlExamples.three.props;

    const {
      gallery: _,
      label = defaults.label,
      value = defaults.value,
      options = defaults.options,
      ...props
    } = h.props;

    return SegmentedControlExample(h, { props: { ...props, label, value, options } });
  },
});

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Segmented Control",
  component: componentStory(SegmentedControlStory, { target: SegmentedControlExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: fromCase(SegmentedControlCases.three).args,
        "Two options": fromCase(SegmentedControlCases.two).args,
        "Three options": fromCase(SegmentedControlCases.three).args,
        "Four options in 320px": fromCase(SegmentedControlCases.four).args,
        "Five options": fromCase(SegmentedControlCases.five).args,
        Narrow: fromCase(SegmentedControlCases.fiveNarrow).args,
        Disabled: fromCase(SegmentedControlCases.disabled).args,
        "Long labels": fromCase(SegmentedControlCases.long).args,
        "Unbroken word": fromCase(SegmentedControlCases.unbroken).args,
        Refused: fromCase(SegmentedControlCases.refused).args,
        "Right to left": fromCase(SegmentedControlCases.rtl).args,
      },
    },
  },
  argTypes: {
    label: { control: "text", if: example },
    value: { control: "text", if: example },
    options: { control: "object", if: example },
    refuses: { control: "text", if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const SegmentedControl: StoryObj = {};
