import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { Lightbox } from "../src/lightbox.ts";
import { LightboxCases } from "./lightbox.cases.ts";

const meta: Meta = {
  title: "Components/Lightbox",
  component: componentStory(fromCase(LightboxCases.gallery).component, { target: Lightbox }),
  parameters: {
    styleLayers: "lightbox",
    effect: {
      presets: {
        "Thumbnail grid": fromCase(LightboxCases.gallery).args,
        "Thumbnail strip": fromCase(LightboxCases["thumbnail-strip"]).args,
        "Open on a portrait photo": fromCase(LightboxCases["portrait-and-landscape"]).args,
      },
      key: ({ preset, open, index, strip }) => `${preset}/${open}/${index}/${strip}`,
    },
  },
  argTypes: {
    slides: { table: { disable: true } },
    openedFrom: { table: { disable: true } },
    id: { table: { disable: true } },
    hideSecond: { table: { disable: true } },
  },
};

export default meta;

/** Open and close a thumbnail to see the viewer transition with the selected styles. */
export const Photos: StoryObj = {};
