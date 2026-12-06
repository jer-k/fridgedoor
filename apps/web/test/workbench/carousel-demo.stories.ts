import { Carousel } from "@fridgedoor/carousel/carousel";
import { componentStory, type Meta, type StoryObj } from "@fridgedoor/storybook";
import { CarouselDemo } from "./carousel-demo.ts";

const meta: Meta = {
  title: "Carousel/Carousel",
  component: componentStory(CarouselDemo, { target: Carousel }),
  args: { layout: "slideshow" },
  parameters: {
    effect: { globalArgs: { look: "look" }, key: ({ layout }) => layout },
  },
};

export default meta;

/** Family photos as a wall slideshow, cards or a synced strip, in the toolbar's look. */
export const PhotoWall: StoryObj = {};
