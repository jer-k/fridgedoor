import { Case } from "@effect/ui/testing";
import { CarouselDemo } from "./carousel-demo.ts";

export const CarouselDemoCases = Case.make(CarouselDemo, {
  "slideshow-gallery": { props: { layout: "slideshow", look: "gallery" } },
  "slideshow-ambient": { props: { layout: "slideshow", look: "ambient" } },
  "slideshow-fridge-door": { props: { layout: "slideshow", look: "fridge-door" } },
  "cards-gallery": { props: { layout: "cards", look: "gallery" } },
  "cards-ambient": { props: { layout: "cards", look: "ambient" } },
  "cards-fridge-door": { props: { layout: "cards", look: "fridge-door" } },
  "synced-gallery": { props: { layout: "synced", look: "gallery" } },
  "synced-ambient": { props: { layout: "synced", look: "ambient" } },
  "synced-fridge-door": { props: { layout: "synced", look: "fridge-door" } },
});
