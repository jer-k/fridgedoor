import { headlessStory, type Meta, type StoryObj } from "@fridgedoor/storybook-effect-ui";
import { Pager, type PagerProps } from "../src/pager.ts";
import { dayProps, PagerMarkup } from "./pager.cases.ts";

const meta: Meta<PagerProps> = {
  title: "Components/Pager",
  component: headlessStory(Pager, (h, pager, { args }) =>
    PagerMarkup(h, pager, args["orientation"] === "vertical" ? "vertical" : "horizontal"),
  ),
  args: { ...dayProps, mouse: true },
  parameters: {
    styleLayers: "pager",
    effect: { eventArgs: { RequestedPage: ({ index }) => ({ index }) } },
  },
};

export default meta;

/** Swipe or page through days. Use orientation and styles to compare the two axes and CSS layers. */
export const DayPager: StoryObj<PagerProps> = { name: "Pager" };
