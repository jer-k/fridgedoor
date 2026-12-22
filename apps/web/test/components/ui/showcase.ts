import type { Component } from "effect/ui";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./showcase.css";

/** The overview's groups, in the order it draws them. */
export const showcaseGroups = [
  "Layout",
  "Actions",
  "Forms",
  "Overlays",
  "Feedback",
  "Display",
] as const;

/** Where a component sits in the library overview. */
export type ShowcaseGroup = (typeof showcaseGroups)[number];

/**
 * What each component's `<name>.cases.ts` exports as `showcase`. The library
 * overview finds it by itself.
 */
export interface Showcase {
  readonly group: ShowcaseGroup;
  readonly name: string;
  /** Draws every variant and state of the component, with no required props. */
  readonly component: Component.Mountable<{}, never>;
}

/** A titled row of examples inside a showcase. */
export const ShowcaseRow = <M>(
  h: Html.H<M>,
  title: string,
  ...examples: ReadonlyArray<View.Input<M, never>>
) =>
  h.div
    .class("fd-showcase-row")
    .children(
      h.p.class("fd-showcase-row__title").children(title),
      h.div.class("fd-showcase-row__examples").children(...examples),
    );
