import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { gaps, gridColumns, gridMinColumns } from "../../../src/components/ui/grid.ts";
import { GridCases } from "./grid.cases.ts";

const base = fromCase(GridCases.medium);

const meta: Meta = {
  title: "Library/Layout/Grid",
  component: componentStory(base.component),
  args: base.args,
  argTypes: {
    columns: { control: "radio", options: gridColumns },
    minColumn: { control: "radio", options: gridMinColumns },
    gap: { control: "select", options: gaps },
    items: { control: "object" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Set columns or minColumn with Controls. columns wins when both are set. */
export const Grid: StoryObj = {};
