import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { CardCases } from "./card.cases.ts";

const gallery = fromCase(CardCases.gallery);

const action = fromCase(CardCases.action);

const singleCard = { arg: "preset", neq: "Gallery" };

const meta: Meta = {
  title: "App/Components/UI/Card",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: action.args,
        Compact: fromCase(CardCases.compact).args,
        "Title only": fromCase(CardCases.titled).args,
        Untitled: fromCase(CardCases.untitled).args,
        "Icon-only action": fromCase(CardCases.iconOnly).args,
        "Focus title": fromCase(CardCases.focus).args,
        "Long title": fromCase(CardCases.long).args,
        "Unbroken word": fromCase(CardCases.unbroken).args,
        "Wide action": fromCase(CardCases.wideAction).args,
      },
    },
  },
  argTypes: {
    title: { control: "text", if: singleCard },
    density: { control: "radio", options: ["standard", "compact"], if: singleCard },
    headingLevel: { control: "radio", options: [2, 3, 4, 5, 6], if: singleCard },
    action: { control: "text", if: singleCard },
    iconOnly: { control: "boolean", if: singleCard },
    focusTitle: { control: "boolean", if: singleCard },
    items: { control: "object", if: singleCard },
    narrow: { control: "boolean", if: singleCard },
    gallery: { table: { disable: true } },
  },
};

export default meta;

export const Card: StoryObj = {};
