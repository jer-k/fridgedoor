import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { PopoverCases, popoverKinds } from "./popover.cases.ts";

const people = fromCase(PopoverCases.people);

const meta: Meta = {
  title: "Library/Overlays/Popover",
  component: componentStory(people.component),
  args: people.args,
  argTypes: { kind: { control: "select", options: popoverKinds } },
};

export default meta;

/** Choose the content with Controls, then open it from its trigger. */
export const Popover: StoryObj = {};
