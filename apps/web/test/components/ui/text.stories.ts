import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { textSizes, textTones } from "../../../src/components/ui/text.ts";
import {
  TextCases,
  TextExample,
  textExampleProps,
  textExamples,
  TextShowcase,
} from "./text.cases.ts";

const base = fromCase(TextCases.plain);

const presets = {
  Gallery: {},
  Playground: base.args,
  Caption: fromCase(TextCases.caption).args,
  Label: fromCase(TextCases.label).args,
  Metadata: fromCase(TextCases.metadata).args,
  Strong: fromCase(TextCases.strong).args,
  "Tabular numbers": fromCase(TextCases.numbers).args,
  Accent: fromCase(TextCases.accent).args,
  Warning: fromCase(TextCases.warning).args,
  Danger: fromCase(TextCases.danger).args,
  "Inline span": fromCase(TextCases.inline).args,
  Time: fromCase(TextCases.time).args,
  Code: fromCase(TextCases.code).args,
  "Long wrapping": fromCase(TextCases.wrapping).args,
  "Unbroken text": fromCase(TextCases.long).args,
  "Right to left": fromCase(TextCases.rtl).args,
};

const TextStory = Html.component({
  name: "TextStory",
  props: Schema.Struct({
    ...textExampleProps.fields,
    text: Schema.optional(textExampleProps.fields.text),
    preset: Schema.Literals(Object.keys(presets)),
  }),
  model: Schema.Void,
  message: Schema.Never,
}).make({
  init: () => undefined,
  update: () => undefined,
  view: (h) => {
    if (h.props.preset === "Gallery") return TextShowcase(h, {});

    const { preset: _, text = textExamples.plain.props.text, ...props } = h.props;

    return TextExample(h, { props: { ...props, text } });
  },
});

const example = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Text",
  component: componentStory(TextStory, { target: TextExample }),
  args: { preset: "Gallery" },
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets,
    },
  },
  argTypes: {
    text: { control: "text", if: example },
    size: { control: "radio", options: textSizes, if: example },
    tone: { control: "radio", options: textTones, if: example },
    strong: { control: "boolean", if: example },
    numbers: { control: "boolean", if: example },
    as: { control: "radio", options: ["p", "span", "time", "code"], if: example },
    narrow: { control: "boolean", if: example },
    rtl: { control: "boolean", if: example },
  },
};

export default meta;

export const Text: StoryObj = {};
