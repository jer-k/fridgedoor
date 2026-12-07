import { Lightbox } from "@fridgedoor/components/lightbox";
import {
  componentStory,
  fromCase,
  type Meta,
  type StoryObj,
} from "@fridgedoor/storybook-effect-ui";
import { LightboxDemoCases } from "./lightbox-demo.cases.ts";

const meta: Meta = {
  title: "Components/Lightbox",
  component: componentStory(fromCase(LightboxDemoCases.album).component, {
    target: Lightbox,
  }),
};

export default meta;

/** A family album that opens photos in a viewer with a filmstrip. */
export const FamilyAlbum: StoryObj = {};
