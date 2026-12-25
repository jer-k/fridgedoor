import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { ChipsCases } from "./chips.cases.ts";

const weekdays = fromCase(ChipsCases.weekdays);

const meta: Meta = {
  title: "Library/Forms/Chips",
  component: componentStory(weekdays.component),
  args: weekdays.args,
  argTypes: {
    set: {
      control: "select",
      options: [
        "weekdays",
        "parts",
        "icons",
        "people",
        "dots",
        "filter",
        "emoji",
        "twelve",
        "names",
      ],
    },
    label: { control: "text" },
    values: { control: "object" },
    multiple: { control: "boolean" },
    list: { control: "boolean" },
    error: { control: "text" },
    disabled: { control: "boolean" },
    disabledValue: { control: "text" },
    refuses: { control: "boolean" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the choices, picks, state, width and direction with Controls. */
export const Chips: StoryObj = {};
