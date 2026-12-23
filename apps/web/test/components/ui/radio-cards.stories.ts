import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { RadioCardsCases } from "./radio-cards.cases.ts";

const three = fromCase(RadioCardsCases.three);

const meta: Meta = {
  title: "Library/Forms/Radio cards",
  component: componentStory(three.component),
  args: three.args,
  argTypes: {
    label: { control: "text" },
    value: { control: "text" },
    options: { control: "object" },
    hint: { control: "text" },
    error: { control: "text" },
    disabled: { control: "boolean" },
    refuses: { control: "text" },
    narrow: { control: "boolean" },
    rtl: { control: "boolean" },
  },
};

export default meta;

/** Change the choices, pick, state, width and direction with Controls. */
export const RadioCards: StoryObj = {};
