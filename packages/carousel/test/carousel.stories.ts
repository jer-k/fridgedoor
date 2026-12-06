import { componentStory, fromCase, type Meta, type StoryObj } from "@fridgedoor/storybook";
import { Carousel } from "../src/carousel.ts";
import { CarouselCases } from "./carousel.cases.ts";

const meta: Meta = {
  title: "Carousel/Carousel",
  component: componentStory(fromCase(CarouselCases.photo).component, { target: Carousel }),
  parameters: {
    effect: {
      presets: {
        Photos: fromCase(CarouselCases.photo).args,
        Slideshow: fromCase(CarouselCases.fade).args,
        Cards: fromCase(CarouselCases.cards).args,
        Loop: fromCase(CarouselCases.loop).args,
        "Variable widths": fromCase(CarouselCases.variable).args,
        "Synced thumbnails": fromCase(CarouselCases.synced).args,
        "Free drag": fromCase(CarouselCases["free-drag"]).args,
        "Auto height": fromCase(CarouselCases["auto-height"]).args,
        Vertical: fromCase(CarouselCases.vertical).args,
      },
      key: ({ preset, layout, playing }) => `${preset}/${layout}/${playing}`,
    },
  },
  argTypes: {
    index: { table: { disable: true } },
    slides: { table: { disable: true } },
    swipeResponse: { table: { disable: true } },
  },
};

export default meta;

/**
 * Generated landscapes in a carousel. Presets cover slideshows, cards, loops
 * and thumbnails; the rest are Controls.
 */
export const Photos: StoryObj = {};
