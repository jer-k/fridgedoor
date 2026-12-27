import type { Html } from "effect/ui/html";
import "./piece.css";

/** The space between a layout piece's children: 4, 8, 12, 16 or 24px, larger on walls. */
export type Gap = "xsmall" | "small" | "medium" | "large" | "xlarge";

/** Every gap, smallest first, for showcases and controls. */
export const gaps: ReadonlyArray<Gap> = ["xsmall", "small", "medium", "large", "xlarge"];

/** The utility each gap draws. */
export const gapClasses: Record<Gap, string> = {
  xsmall: "gap-1",
  small: "gap-2",
  medium: "gap-3",
  large: "gap-4",
  xlarge: "gap-6",
};

const reset = "fd-piece m-0 box-border min-w-0 border-0 p-0";

/**
 * Writes a piece's classes onto the caller's builder, replacing any it has. A
 * `ul` or `ol` loses its markers, so it also says it's still a list, which
 * WebKit would otherwise drop.
 */
export const dress = <M, R, E, N, Tag extends string>(
  element: Html.Element<M, R, E, N, Tag>,
  classes: string,
): Html.Element<M, R, E, N, Tag> => {
  const dressed = element.attr("class", `${reset} ${classes}`);

  if (dressed.tag !== "ul" && dressed.tag !== "ol") return dressed;

  return dressed.elementAttrs.role === undefined ? dressed.attr("role", "list") : dressed;
};
