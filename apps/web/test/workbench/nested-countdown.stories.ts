import { Carousel } from "@fridgedoor/components/carousel";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { NestedCountdownCases } from "./nested-countdown.cases.ts";

const meta: Meta = {
  title: "Components/Carousel",
  component: componentStory(fromCase(NestedCountdownCases.gallery).component, { target: Carousel }),
  parameters: { effect: { globalArgs: { look: "look" } } },
};

export default meta;

/** A rotating carousel with another carousel inside one of its slides. */
export const NestedCarousels: StoryObj = {};
