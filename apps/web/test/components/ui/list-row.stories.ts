import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ListRowCases, listScenarios } from "./list-row.cases.ts";

const pressable = fromCase(ListRowCases.pressable);

const meta: Meta = {
  title: "Library/Layout/List row",
  component: componentStory(pressable.component),
  args: pressable.args,
  argTypes: {
    scenario: { control: "select", options: listScenarios },
    narrow: { control: "boolean" },
  },
};

export default meta;

/** Choose the rows and the container width with Controls. */
export const ListRow: StoryObj = {};
