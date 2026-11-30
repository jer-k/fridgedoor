import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "CarouselRotation";

const directory = resolve(import.meta.dirname, "../../../.agents/skills/verify-carousel-rotation");

/** Load the checked-in autoplay model and one of its controlled consumer configurations. */
export function rotationSpec(consumer: "Accept" | "Refuse" | "Lag") {
  return {
    root,
    modules: { [root]: readFileSync(resolve(directory, `${root}.tla`), "utf8") },
    config: readFileSync(resolve(directory, `${consumer}.cfg`), "utf8"),
  };
}
