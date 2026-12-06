import { componentStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { FirstRunNoDeps } from "../../src/components/first-run.ts";

const meta: Meta = {
  title: "App/First run",
  globals: { theme: "light" },
  component: componentStory(FirstRunNoDeps),
  args: { settingsHref: "/settings" },
};

export default meta;

/** The welcome shown to a household with no members yet. */
export const FirstRun: StoryObj = { name: "First run" };
