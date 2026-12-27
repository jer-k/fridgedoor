import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { gaps, rowAligns, rowJustifies } from "../../../src/components/ui/row.ts";
import { RowCases } from "./row.cases.ts";

const base = fromCase(RowCases.first);

const meta: Meta = {
  title: "Library/Layout/Row",
  component: componentStory(base.component),
  args: base.args,
  argTypes: {
    text: { control: "text" },
    control: { control: "text" },
    gap: { control: "select", options: gaps },
    align: { control: "radio", options: rowAligns },
    justify: { control: "radio", options: rowJustifies },
    grow: { control: "radio", options: ["first", "last"] },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the alignment, growing child and words with Controls. */
export const Row: StoryObj = {};
