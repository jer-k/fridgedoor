import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Ticker } from "../src/ticker.ts";
import { TickerCases } from "./ticker.cases.ts";

const inventory = fromCase(TickerCases.inventory);

const balance = fromCase(TickerCases.balance);

const meta: Meta = {
  title: "Components/Ticker",
  component: componentStory(inventory.component, { target: Ticker }),
  parameters: {
    styleLayers: "ticker",
    effect: {
      presets: { Inventory: inventory.args, Balance: balance.args },
      key: ({ preset }) => preset,
    },
  },
};

export default meta;

/** Change a dashboard value with the buttons or Controls and watch the number catch up. */
export const DashboardValue: StoryObj = {};
