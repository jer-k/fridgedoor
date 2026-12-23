import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { MenuCases, menuKinds } from "./menu.cases.ts";

const plain = fromCase(MenuCases.plain);

const meta: Meta = {
  title: "Library/Overlays/Menu",
  component: componentStory(plain.component),
  args: plain.args,
  argTypes: { kind: { control: "select", options: menuKinds } },
};

export default meta;

/** Choose the actions with Controls, then open it from its trigger. */
export const Menu: StoryObj = {};
