import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { dashboardGridExampleProps, TodayGridCases } from "./dashboard-grid.cases.ts";

const gallery = fromCase(TodayGridCases.responsive);

const meta: Meta = {
  title: "App/Components/Dashboard Grid",
  component: componentStory(gallery.component),
  args: gallery.args,
  parameters: {
    styleLayers: false,
    effect: {
      key: (args) => JSON.stringify([args["preset"], args["showMealPlan"]]),
      presets: {
        Gallery: gallery.args,
        "Single column": fromCase(TodayGridCases.narrow).args,
        "Meal plan hidden": fromCase(TodayGridCases["meal-plan-hidden"]).args,
      },
    },
  },
  argTypes: {
    width: {
      name: "Container width",
      control: { type: "inline-radio", labels: { responsive: "Responsive", narrow: "Narrow" } },
      options: dashboardGridExampleProps.fields.width.literals,
    },
    showMealPlan: { name: "Show meal plan", control: "boolean" },
  },
};

export default meta;

export const DashboardGrid: StoryObj = {};
