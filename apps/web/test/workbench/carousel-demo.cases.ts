import { Case } from "effect/ui/testing";
import { CarouselDemo } from "./carousel-demo.ts";

export const CarouselDemoCases = Case.make(CarouselDemo, {
  slideshow: { props: { layout: "slideshow" } },
  cards: { props: { layout: "cards" } },
  synced: { props: { layout: "synced" } },
});
