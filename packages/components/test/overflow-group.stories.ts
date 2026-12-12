import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { OverflowGroup } from "../src/overflow-group.ts";
import { OverflowGroupCases } from "./overflow-group.cases.ts";

const narrow = fromCase(OverflowGroupCases.narrow);

const meta: Meta = {
  title: "Components/Overflow Group",
  component: componentStory(narrow.component, { target: OverflowGroup }),
  parameters: {
    styleLayers: "overflow-group",
    effect: {
      presets: {
        Narrow: narrow.args,
        Wide: fromCase(OverflowGroupCases.wide).args,
        "Count only": fromCase(OverflowGroupCases.counter).args,
        Empty: fromCase(OverflowGroupCases.empty).args,
      },
    },
  },
  argTypes: {
    items: { table: { disable: true } },
    width: { control: { type: "range", min: 0, max: 520, step: 1 } },
    gap: { control: { type: "range", min: 0, max: 32, step: 1 } },
  },
};

export default meta;

/** Change the width and gap to see which packing-list items fit. */
export const PackingList: StoryObj = {};
