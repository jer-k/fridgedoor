import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { TodayLayoutEditorNoDeps } from "#displays/components/today-layout-editor";
import { TodayLayoutEditorCases } from "./today-layout-editor.cases.ts";

const example = fromCase(TodayLayoutEditorCases.defaults);

const meta: Meta = {
  title: "Household/Today layout",
  component: componentStory(example.component, { target: TodayLayoutEditorNoDeps }),
  parameters: { effect: { layer: example.layer } },
};

export default meta;

export const Editor: StoryObj = {};
