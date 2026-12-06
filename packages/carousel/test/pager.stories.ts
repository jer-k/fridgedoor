import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook";
import { Pager, type PagerProps } from "../src/pager.ts";
import { dayProps, PagerMarkup } from "./pager.cases.ts";

const meta: Meta<PagerProps> = {
  title: "Carousel/Pager",
  component: headlessStory(Pager, (h, pager, { args }) =>
    PagerMarkup(h, pager, args["orientation"] === "vertical" ? "vertical" : "horizontal"),
  ),
  args: { ...dayProps, mouse: true },
  parameters: {
    effect: { eventArgs: { RequestedPage: ({ index }) => ({ index }) } },
  },
};

export default meta;

/** Days paged by swipe, drag, keys or buttons. Bounds, axis and direction are Controls. */
export const DayPager: StoryObj<PagerProps> = { name: "Pager" };
