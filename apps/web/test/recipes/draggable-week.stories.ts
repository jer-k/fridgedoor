import { DragArea } from "@fridgedoor/components/dnd";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DraggableWeekCases } from "./draggable-week.cases.ts";

const meta: Meta = {
  title: "Recipes/Draggable week",
  component: componentStory(fromCase(DraggableWeekCases.week).component, { target: DragArea }),
};

export default meta;

/** Move calendar occurrences onto timed slots or dates in the all-day row. */
export const Week: StoryObj = {};
