import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { gaps } from "../../../src/components/ui/stack.ts";
import { StackCases } from "./stack.cases.ts";

const base = fromCase(StackCases.plain);

const meta: Meta = {
  title: "Library/Layout/Stack",
  component: componentStory(base.component),
  args: base.args,
  argTypes: {
    gap: { control: "select", options: gaps },
    as: { control: "radio", options: ["div", "list", "form", "section"] },
    items: { control: "object" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

export const Stack: StoryObj = {};
