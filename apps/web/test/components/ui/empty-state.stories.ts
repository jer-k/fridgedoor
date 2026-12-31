import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { EmptyStateCases } from "./empty-state.cases.ts";
import { iconGlyphs } from "./icons.ts";

const gallery = fromCase(EmptyStateCases.gallery);

const playground = fromCase(EmptyStateCases.everything);

const example = { arg: "preset", neq: "Gallery" };

const icons = ["", ...iconGlyphs.keys()];

const meta: Meta = {
  title: "App/Components/UI/Empty State",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery.args,
        Playground: playground.args,
        "Title only": fromCase(EmptyStateCases.titleOnly).args,
        "With message": fromCase(EmptyStateCases.message).args,
        "With icon": fromCase(EmptyStateCases.icon).args,
        "With action": fromCase(EmptyStateCases.search).args,
        "In a card": fromCase(EmptyStateCases.card).args,
        "Long wrapping content": fromCase(EmptyStateCases.long).args,
        "Unbroken text": fromCase(EmptyStateCases.unbroken).args,
      },
    },
  },
  argTypes: {
    title: { control: "text", if: example },
    message: { control: "text", if: example },
    icon: {
      control: "select",
      options: icons,
      if: example,
    },
    action: { control: "text", if: example },
    actionIcon: { name: "Action icon", control: "select", options: icons, if: example },
    card: { control: "boolean", if: example },
    narrow: { control: "boolean", if: example },
  },
};

export default meta;

export const EmptyState: StoryObj = {};
