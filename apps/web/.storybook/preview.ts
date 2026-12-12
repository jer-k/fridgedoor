import type { Preview } from "@fridgedoor/storybook-effect-ui";
import "../src/styles.css";
import "@fridgedoor/calendar/ui/base.css";
import "@fridgedoor/calendar/ui/default.css";
import "../../../packages/calendar/test/ui/month-demo.cases.css";
import pagerBase from "@fridgedoor/components/pager/base.css?inline";
import carouselBase from "@fridgedoor/components/carousel/base.css?inline";
import lightboxBase from "@fridgedoor/components/lightbox/base.css?inline";
import pagerDefault from "@fridgedoor/components/pager/default.css?inline";
import carouselDefault from "@fridgedoor/components/carousel/default.css?inline";
import lightboxDefault from "@fridgedoor/components/lightbox/default.css?inline";
import pullToRefreshBase from "@fridgedoor/components/pull-to-refresh/base.css?inline";
import overflowGroupBase from "@fridgedoor/components/overflow-group/base.css?inline";
import pullToRefreshDefault from "@fridgedoor/components/pull-to-refresh/default.css?inline";
import overflowGroupDefault from "@fridgedoor/components/overflow-group/default.css?inline";
import flipClockBase from "@fridgedoor/components/flip-clock/base.css?inline";
import flipClockDefault from "@fridgedoor/components/flip-clock/default.css?inline";
import photoDemos from "../test/workbench/photo-demos.css?inline";
import carouselCases from "../../../packages/components/test/carousel.cases.css?inline";
import "../../../packages/components/test/overflow-group.cases.css";
import "./preview.css";
import { styleLayers } from "./style-layers.ts";

const carouselStyles = styleLayers({
  bases: {
    pager: pagerBase,
    carousel: carouselBase,
    lightbox: lightboxBase,
    "pull-to-refresh": pullToRefreshBase,
    "overflow-group": overflowGroupBase,
    "flip-clock": flipClockBase,
  },
  themes: {
    pager: pagerDefault,
    carousel: carouselDefault,
    lightbox: lightboxDefault,
    "pull-to-refresh": pullToRefreshDefault,
    "overflow-group": overflowGroupDefault,
    "flip-clock": flipClockDefault,
  },
  fixtures: [photoDemos, carouselCases],
});

const preview: Preview = {
  ...carouselStyles,
  decorators: [
    ...carouselStyles.decorators,
    (story, { globals }) => ({
      ...story(),
      dataset: {
        theme: globals["theme"] === "system" ? undefined : globals["theme"],
        density: globals["density"],
      },
    }),
  ],
  globalTypes: {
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
  initialGlobals: { theme: "light", density: "standard" },
  parameters: { layout: "fullscreen" },
};

export default preview;
