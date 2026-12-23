import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { SelectCases } from "./select.cases.ts";

const picked = fromCase(SelectCases.picked);

const meta: Meta = {
  title: "Library/Forms/Select",
  component: componentStory(picked.component),
  args: picked.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    options: { control: "object" },
    placeholder: { control: "text" },
    hint: { control: "text" },
    error: { control: "text" },
    optional: { control: "boolean" },
    disabled: { control: "boolean" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
    layout: { control: "select", options: ["pair", "dialog", "sheet", "low", "edges"] },
  },
};

export default meta;

/** Change the choices, pick, state, width, direction and surroundings with Controls. */
export const Select: StoryObj = {};
