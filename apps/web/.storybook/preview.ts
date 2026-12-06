import type { Preview } from "@fridgedoor/storybook-effect-ui";
import "../src/styles.css";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/figtree/latin-400.css";
import "@fontsource/figtree/latin-600.css";
import "@fontsource/figtree/latin-700.css";
import "@fontsource/fraunces/latin-700.css";
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/caveat/latin-700.css";
import "@fridgedoor/calendar/ui/styles.css";
import "@fridgedoor/calendar/ui/looks.css";
import "../../../packages/calendar/test/ui/month-demo.cases.css";
import pagerLayout from "@fridgedoor/components/pager/styles.css?inline";
import carouselLayout from "@fridgedoor/components/carousel/styles.css?inline";
import lightboxLayout from "@fridgedoor/components/lightbox/styles.css?inline";
import carouselLooks from "@fridgedoor/components/looks.css?inline";
import photoDemos from "../test/workbench/photo-demos.css?inline";
import carouselCases from "../../../packages/components/test/carousel.cases.css?inline";
import "./preview.css";
import { styleLayers } from "./style-layers.ts";

const carouselStyles = styleLayers({
  layouts: { pager: pagerLayout, carousel: carouselLayout, lightbox: lightboxLayout },
  looks: [carouselLooks],
  fixtures: [photoDemos, carouselCases],
});

const preview: Preview = {
  ...carouselStyles,
  decorators: [
    ...carouselStyles.decorators,
    (story, { globals }) => ({
      ...story(),
      dataset: {
        look: globals["look"],
        theme: globals["theme"] === "system" ? undefined : globals["theme"],
        density: globals["density"],
      },
    }),
  ],
  globalTypes: {
    look: {
      description: "Visual look",
      toolbar: {
        title: "Look",
        icon: "paintbrush",
        items: [
          { value: "gallery", title: "Gallery" },
          { value: "ambient", title: "Ambient" },
          { value: "fridge-door", title: "Fridge door" },
        ],
        dynamicTitle: true,
      },
    },
    theme: {
      description: "Colour scheme",
      toolbar: {
        title: "Theme",
        icon: "mirror",
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
          { value: "system", title: "System" },
        ],
        dynamicTitle: true,
      },
    },
    density: {
      description: "Reading distance",
      toolbar: {
        title: "Density",
        icon: "component",
        items: [
          { value: "standard", title: "Standard" },
          { value: "wall", title: "Wall" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { look: "gallery", theme: "light", density: "standard" },
  parameters: { layout: "fullscreen" },
};

export default preview;
