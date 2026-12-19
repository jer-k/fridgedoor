import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TodayLayoutEditorNoDeps } from "../../src/display/today-layout-editor.ts";
import { TodayLayoutEditorCases } from "./today-layout-editor.cases.ts";

const example = fromCase(TodayLayoutEditorCases.defaults);

const meta: Meta = {
  title: "Household/Today layout",
  component: componentStory(example.component, { target: TodayLayoutEditorNoDeps }),
  parameters: { effect: { layer: example.layer } },
};

export default meta;

/** The per-display widget editor, opened from Today. */
export const Editor: StoryObj = {};
