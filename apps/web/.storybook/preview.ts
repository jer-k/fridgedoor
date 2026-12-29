import type { Preview } from "@fridgedoor/storybook-effect-ui";
import "../test/components/ui/showcase.css";
import "../src/styles.css";
import "@fridgedoor/calendar/ui/base.css";
import "@fridgedoor/calendar/ui/default.css";
import "../../../packages/calendar/test/ui/month-demo.cases.css";
import "../../../packages/calendar/test/ui/time-grid.cases.css";
import pullExample from "../../../packages/components/test/pull-to-refresh.cases.css?inline";
import marqueeBase from "@fridgedoor/components/marquee/base.css?inline";
import pagerBase from "@fridgedoor/components/pager/base.css?inline";
import swipeActionsBase from "@fridgedoor/components/swipe-actions/base.css?inline";
import carouselBase from "@fridgedoor/components/carousel/base.css?inline";
import tickerBase from "@fridgedoor/components/ticker/base.css?inline";
import lightboxBase from "@fridgedoor/components/lightbox/base.css?inline";
import marqueeDefault from "@fridgedoor/components/marquee/default.css?inline";
import pagerDefault from "@fridgedoor/components/pager/default.css?inline";
import swipeActionsDefault from "@fridgedoor/components/swipe-actions/default.css?inline";
import carouselDefault from "@fridgedoor/components/carousel/default.css?inline";
import tickerDefault from "@fridgedoor/components/ticker/default.css?inline";
import lightboxDefault from "@fridgedoor/components/lightbox/default.css?inline";
import dashboardGridBase from "@fridgedoor/components/dashboard-grid/base.css?inline";
import overflowGroupBase from "@fridgedoor/components/overflow-group/base.css?inline";
import dashboardGridDefault from "@fridgedoor/components/dashboard-grid/default.css?inline";
import overflowGroupDefault from "@fridgedoor/components/overflow-group/default.css?inline";
import pullToRefreshBase from "@fridgedoor/components/pull-to-refresh/base.css?inline";
import flipClockBase from "@fridgedoor/components/flip-clock/base.css?inline";
import pullToRefreshDefault from "@fridgedoor/components/pull-to-refresh/default.css?inline";
import flipClockDefault from "@fridgedoor/components/flip-clock/default.css?inline";
import photoDemos from "../test/workbench/photo-demos.css?inline";
import carouselCases from "../../../packages/components/test/carousel.cases.css?inline";
import "../../../packages/components/test/overflow-group.cases.css";
import "./preview.css";
import { styleLayers } from "./style-layers.ts";

const componentStyles = styleLayers({
  bases: {
    marquee: marqueeBase,
    pager: pagerBase,
    "swipe-actions": swipeActionsBase,
    carousel: carouselBase,
    ticker: tickerBase,
    lightbox: lightboxBase,
    "dashboard-grid": dashboardGridBase,
    "overflow-group": overflowGroupBase,
    "pull-to-refresh": [pullToRefreshBase, pullExample].join("\n"),
    "flip-clock": flipClockBase,
  },
  themes: {
    marquee: marqueeDefault,
    pager: pagerDefault,
    "swipe-actions": swipeActionsDefault,
    carousel: carouselDefault,
    ticker: tickerDefault,
    lightbox: lightboxDefault,
    "dashboard-grid": dashboardGridDefault,
    "overflow-group": overflowGroupDefault,
    "pull-to-refresh": pullToRefreshDefault,
    "flip-clock": flipClockDefault,
  },
  fixtures: [photoDemos, carouselCases],
});

const preview: Preview = {
  ...componentStyles,
  decorators: [
    ...componentStyles.decorators,
    (story, { globals, title }) => ({
      ...story(),
      dataset: {
        theme: globals["theme"] === "system" ? undefined : globals["theme"],
        density: globals["density"],
        orchard: /^(App|Display|Household|Library|Tasks)\//.test(title) ? "" : undefined,
        palette: globals["palette"] === "orchard" ? undefined : globals["palette"],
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
    palette: {
      description: "Orchard palette",
      toolbar: {
        title: "Palette",
        icon: "paintbrush",
        items: [
          { value: "orchard", title: "Orchard" },
          { value: "cider", title: "Cider" },
          { value: "plum", title: "Plum" },
          { value: "slate", title: "Slate" },
        ],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "light", density: "standard", palette: "orchard" },
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
};

export default preview;
