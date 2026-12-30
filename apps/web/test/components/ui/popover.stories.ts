import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { PopoverCases, popoverKinds, popoverLabels } from "./popover.cases.ts";

const people = fromCase(PopoverCases.people);

const gallery = {};

const meta: Meta = {
  title: "App/Components/UI/Popover",
  component: componentStory(people.component),
  args: gallery,
  parameters: {
    effect: {
      key: (args) => String(args["preset"]),
      presets: {
        Gallery: gallery,
        Playground: people.args,
        ...Object.fromEntries(
          popoverKinds.map((kind) => [popoverLabels[kind], fromCase(PopoverCases[kind]).args]),
        ),
      },
    },
  },
  argTypes: { kind: { control: "select", options: popoverKinds } },
};

export default meta;

export const Popover: StoryObj = {};
