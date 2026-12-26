import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { textSizes, textTones } from "../../../src/components/ui/text.ts";
import { TextCases } from "./text.cases.ts";

const base = fromCase(TextCases.plain);

const meta: Meta = {
  title: "Library/Display/Text",
  component: componentStory(base.component),
  args: base.args,
  argTypes: {
    text: { control: "text" },
    size: { control: "radio", options: textSizes },
    tone: { control: "radio", options: textTones },
    strong: { control: "boolean" },
    numbers: { control: "boolean" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the size, tone and words with Controls. */
export const Text: StoryObj = {};
