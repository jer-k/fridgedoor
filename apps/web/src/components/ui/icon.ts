import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

/**
 * The strokes of one icon on a 24 by 24 grid. Each glyph lives in its own
 * module under `icons/`, so a page bundles only the glyphs it imports. The
 * library owns the glyphs: lint rejects constructing one outside it.
 */
export class IconGlyph {
  readonly #paths: ReadonlyArray<string>;

  /** Wraps SVG path data drawn for a 2px round stroke. */
  constructor(paths: ReadonlyArray<string>) {
    this.#paths = paths;
  }

  get paths(): ReadonlyArray<string> {
    return this.#paths;
  }
}

/**
 * Draws an icon in the current text color. It is hidden from assistive
 * technology unless it has a `label`. A numeric `size` follows the surrounding
 * text in `em`. Use `control` beside a control label or in an icon button.
 */
export const Icon = <M>(
  h: Html.H<M>,
  options: {
    readonly icon: IconGlyph;
    readonly label?: string | undefined;
    readonly size?: number | "control" | undefined;
  },
): View.Element<M> => {
  const { icon, label, size = 1.2 } = options;

  return View.build(
    h.svg.class(size === "control" ? "size-control-icon shrink-0" : "shrink-0").attrs({
      viewBox: "0 0 24 24",
      width: size === "control" ? undefined : `${size}em`,
      height: size === "control" ? undefined : `${size}em`,
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "2",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      role: label === undefined ? undefined : "img",
      "aria-label": label,
      "aria-hidden": label === undefined ? "true" : undefined,
    }),
    icon.paths.map((path) => h.path.attr("d", path)),
  );
};
