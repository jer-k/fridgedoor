import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { DashboardCardCases } from "./dashboard-card.cases.ts";

const { component, args } = fromCase(DashboardCardCases.plans);

const meta: Meta<typeof args> = {
  title: "App/Dashboard card",
  component: componentStory(component),
  args,
  parameters: { controls: { include: ["title", "showAction"] } },
  argTypes: {
    title: { name: "Heading", control: "text" },
    showAction: { name: "Show header action", control: "boolean" },
  },
};

export default meta;

/** A household plans panel with a working header action. */
export const Plans: StoryObj<typeof args> = {};
