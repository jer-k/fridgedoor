import { Carousel } from "@fridgedoor/components/carousel";
import { componentStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { CarouselDemo } from "./carousel-demo.ts";

const meta: Meta = {
  title: "Components/Carousel",
  component: componentStory(CarouselDemo, { target: Carousel }),
  args: { layout: "slideshow" },
  parameters: {
    effect: { key: ({ layout }) => layout },
  },
};

export default meta;

/** Family photos as a wall slideshow, cards or a synced strip. */
export const PhotoWall: StoryObj = {};
