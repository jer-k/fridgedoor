import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CardCases } from "./card.cases.ts";

const action = fromCase(CardCases.action);

const meta: Meta = {
  title: "Library/Layout/Card",
  component: componentStory(action.component),
  args: action.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        "With action": action.args,
        Compact: fromCase(CardCases.compact).args,
        "Title only": fromCase(CardCases.titled).args,
        Untitled: fromCase(CardCases.untitled).args,
        "Focus title": fromCase(CardCases.focus).args,
        "Long title": fromCase(CardCases.long).args,
        "Unbroken word": fromCase(CardCases.unbroken).args,
        "Wide action": fromCase(CardCases.wideAction).args,
      },
    },
  },
  argTypes: {
    title: { control: "text" },
    density: { control: "radio", options: ["standard", "compact"] },
    headingLevel: { control: "radio", options: [2, 3, 4, 5, 6] },
    action: { control: "text" },
    focusTitle: { control: "boolean" },
    items: { control: "object" },
    narrow: { control: "boolean" },
  },
};

export default meta;

export const Card: StoryObj = {};
