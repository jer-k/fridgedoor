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
  component: componentStory(fromCase(NestedCountdownCases.slideshow).component, {
    target: Carousel,
  }),
};

export default meta;

export const NestedCarousels: StoryObj = {};
