import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ToolbarCases } from "./toolbar.cases.ts";

const calendar = fromCase(ToolbarCases.startAndEnd);

const meta: Meta = {
  title: "Library/Layout/Toolbar",
  component: componentStory(calendar.component),
  args: { ...calendar.args, narrow: false },
  argTypes: {
    label: { control: "text" },
    steps: { control: "boolean" },
    start: { control: "object" },
    end: { control: "object" },
    viewSwitch: { control: "boolean" },
    canAdd: { control: "boolean" },
    narrow: { control: "boolean" },
  },
  parameters: {
    effect: {
      presets: {
        Calendar: calendar.args,
        "Start only": {
          ...fromCase(ToolbarCases.startOnly).args,
          viewSwitch: false,
          canAdd: false,
        },
        "Many controls": fromCase(ToolbarCases.many).args,
        "Long labels": fromCase(ToolbarCases.long).args,
      },
    },
  },
};

export default meta;

/** Change the groups and the width with Controls. */
export const Toolbar: StoryObj = {};
