import type { Preview } from "@fridgedoor/storybook";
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
import "@fridgedoor/carousel/pager/styles.css";
import "@fridgedoor/carousel/carousel/styles.css";
import "@fridgedoor/carousel/lightbox/styles.css";
import "@fridgedoor/carousel/looks.css";
import "../test/workbench/photo-demos.css";
import "../../../packages/carousel/test/carousel.cases.css";
import "./preview.css";

const preview: Preview = {
  decorators: [
    (story, { globals }) => ({
      ...story(),
      dataset: { look: globals["look"], theme: globals["theme"], density: globals["density"] },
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
