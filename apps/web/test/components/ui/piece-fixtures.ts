import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./piece-fixtures.css";

/** A word with no place to break, for the overflow cases. */
export const unbroken = "Supercalifragilisticexpialidocioushouseholdgroceries";

/** A filled box, so a picture shows where a piece puts its children. */
export const tile = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div.class("fd-piece-tile").children(...children);

/** A dashed outline showing how wide a piece is. */
export const frame = <M>(h: Html.H<M>, ...children: ReadonlyArray<View.Input<M, never>>) =>
  h.div.class("fd-piece-frame").children(...children);
