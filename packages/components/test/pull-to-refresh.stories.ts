import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { PullToRefresh } from "../src/pull-to-refresh.ts";
import { PullToRefreshCases } from "./pull-to-refresh.cases.ts";

const pantry = fromCase(PullToRefreshCases.pantry);

const meta: Meta = {
  title: "Components/Pull to refresh",
  component: componentStory(pantry.component, { target: PullToRefresh }),
  parameters: {
    styleLayers: "pull-to-refresh",
    effect: {
      presets: { Pantry: pantry.args, "Short list": fromCase(PullToRefreshCases.short).args },
    },
  },
  argTypes: { manualCompletion: { table: { disable: true } } },
};

export default meta;

/** Update the sample inventory by pulling down on touch or pressing Refresh pantry. */
export const Pantry: StoryObj = {};
