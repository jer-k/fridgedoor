import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Carousel } from "../src/carousel.ts";
import { CarouselCases } from "./carousel.cases.ts";

const meta: Meta = {
  title: "Components/Carousel",
  component: componentStory(fromCase(CarouselCases.photo).component, { target: Carousel }),
  parameters: {
    styleLayers: "carousel",
    effect: {
      presets: {
        Photos: fromCase(CarouselCases.photo).args,
        Slideshow: { ...fromCase(CarouselCases.fade).args, dots: true },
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
 * Generated landscapes with selectable styles. Use the Slideshow preset to
 * see fade transitions and rotating dots, and use the Look toolbar to vary the countdown.
 */
export const Photos: StoryObj = {};
