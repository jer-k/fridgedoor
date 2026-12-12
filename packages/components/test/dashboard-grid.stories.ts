import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DashboardGrid } from "../src/dashboard-grid.ts";
import { DashboardGridCases } from "./dashboard-grid.cases.ts";

const responsive = fromCase(DashboardGridCases.responsive);

const meta: Meta = {
  title: "Components/Dashboard Grid",
  component: componentStory(responsive.component, { target: DashboardGrid }),
  args: responsive.args,
  parameters: {
    styleLayers: "dashboard-grid",
    effect: {
      presets: { Responsive: responsive.args, Narrow: fromCase(DashboardGridCases.narrow).args },
    },
  },
  argTypes: {
    maxColumns: { control: { type: "number", min: 1, max: 8, step: 1 } },
    minColumnWidth: { control: { type: "number", min: 80, step: 10 } },
    gap: { control: { type: "number", min: 0, step: 1 } },
    width: { control: { type: "number", min: 120, step: 10 } },
  },
};

export default meta;

/** Resize widgets with the buttons, or move them with DragArea handles. */
export const Workspace: StoryObj = {};
