import type { Html } from "effect/ui/html";
import { smallGap } from "./spacing.ts";
import "./piece.css";

export type Gap =
  | "2xsmall"
  | "xsmall"
  | "small"
  | "medium"
  | "large"
  | "xlarge"
  | "2xlarge"
  | "3xlarge";

export const gaps: ReadonlyArray<Gap> = [
  "2xsmall",
  "xsmall",
  "small",
  "medium",
  "large",
  "xlarge",
  "2xlarge",
  "3xlarge",
];

export const gapClasses: Record<Gap, string> = {
  "2xsmall": "gap-2xsmall",
  xsmall: "gap-1",
  small: smallGap.className,
  medium: "gap-3",
  large: "gap-4",
  xlarge: "gap-6",
  "2xlarge": "gap-2xlarge",
  "3xlarge": "gap-3xlarge",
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
