import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import type { Gap } from "../../../src/components/ui/row.ts";
import "./piece-fixtures.css";

/** A word with no place to break, for the overflow cases. */
export const unbroken = "Supercalifragilisticexpialidocioushouseholdgroceries";

export const gapPixels: Record<Gap, number> = {
  "2xsmall": 2,
  xsmall: 4,
  small: 8,
  medium: 12,
  large: 16,
  xlarge: 24,
  "2xlarge": 32,
  "3xlarge": 48,
};

export const tileClass =
  "box-border min-w-0 rounded-control bg-fill px-3 py-2 text-body text-ink wrap-anywhere";

/** A filled box, so a picture shows where a piece puts its children. */
export const tile = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div.class(tileClass).children(...children);

/** A dashed outline showing how wide a piece is. */
export const frame = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div
    .class(
      "box-border w-full max-w-full min-w-0 rounded-control border border-dashed border-control p-3",
    )
    .children(...children);
