import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { FirstRunCases } from "./first-run.cases.ts";

const empty = fromCase(FirstRunCases["empty-household"]);

const meta: Meta = {
  title: "App/Components/First Run",
  component: componentStory(empty.component),
  args: empty.args,
  parameters: {
    controls: { include: ["preset", "settingsHref"] },
    effect: {
      presets: {
        "Empty household": empty.args,
        "Alongside tasks": fromCase(FirstRunCases["alongside-tasks"]).args,
      },
    },
  },
  argTypes: {
    settingsHref: { name: "Settings destination", control: "text" },
    alongsideTasks: { table: { disable: true } },
  },
};

export default meta;

export const FirstRun: StoryObj = {};
