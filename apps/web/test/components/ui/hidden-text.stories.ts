import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import {
  hiddenTextExampleProps,
  HiddenTextCases,
  HiddenTextExample,
  hiddenTextExamples,
  HiddenTextShowcase,
} from "./hidden-text.cases.ts";

const HiddenTextStory = Html.component({
  name: "HiddenTextStory",
  props: Schema.Struct({
    ...hiddenTextExampleProps.fields,
    label: Schema.optional(hiddenTextExampleProps.fields.label),
    gallery: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.gallery === true) return HiddenTextShowcase(h, {});

    const { gallery: _, label = hiddenTextExamples.status.props.label, ...props } = h.props;

    return HiddenTextExample(h, { props: { ...props, label } });
  },
});

const base = fromCase(HiddenTextCases.status);

const gallery = { gallery: true };

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Hidden Text",
  component: componentStory(HiddenTextStory, { target: HiddenTextExample }),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: base.args,
        "Live status": base.args,
        "Inline context": fromCase(HiddenTextCases.inline).args,
        "Standalone text": fromCase(HiddenTextCases.standalone).args,
        "Narrow inline context": fromCase(HiddenTextCases.narrow).args,
      },
    },
  },
  argTypes: {
    mode: { control: "radio", options: ["status", "inline", "standalone"], if: example },
    label: { control: "text", if: example },
    hiddenLabel: { control: "text", if: example },
    narrow: { control: "boolean", if: example },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const HiddenText: StoryObj = {};
