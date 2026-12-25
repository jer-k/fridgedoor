import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CheckRowCases } from "./check-row.cases.ts";

const chores = fromCase(CheckRowCases.chores);

const meta: Meta = {
  title: "Library/Forms/CheckRow",
  component: componentStory(chores.component),
  args: chores.args,
  argTypes: {
    fixture: { control: "radio", options: ["one", "chores", "items", "aisle"] },
    title: { control: "text" },
    detail: { control: "text" },
    state: { control: "text" },
    warning: { control: "boolean" },
    checked: { control: "boolean" },
    locked: { control: "boolean" },
    disabled: { control: "boolean" },
    detailBeside: { control: "boolean" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the rows, the text and the state with Controls. The text ones apply to `one`. */
export const CheckRow: StoryObj = {};
