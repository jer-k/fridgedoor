import { DragArea } from "@fridgedoor/components/dnd";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DraggableWeekCases } from "./draggable-week.cases.ts";

const week = fromCase(DraggableWeekCases.week);

const meta: Meta = {
  title: "Recipes/Draggable week",
  component: componentStory(week.component, { target: DragArea }),
  args: week.args,
  argTypes: {
    keyboard: { name: "Keyboard dragging", control: "boolean" },
  },
};

export default meta;

/** Move calendar occurrences onto timed slots or dates in the all-day row. */
export const Week: StoryObj = {};
