import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { dress } from "./internal/piece.ts";

export type TextSize = "body" | "caption" | "label" | "metadata";

export type TextTone = "ink" | "muted" | "accent" | "warning" | "danger";

export const textSizes: ReadonlyArray<TextSize> = ["body", "caption", "label", "metadata"];

export const textTones: ReadonlyArray<TextTone> = ["ink", "muted", "accent", "warning", "danger"];

const sizes: Record<TextSize, string> = {
  body: "text-body",
  caption: "text-caption",
  label: "text-label",
  metadata: "text-metadata",
};

const tones: Record<TextTone, string> = {
  ink: "text-ink",
  muted: "text-muted",
  accent: "text-accent",
  warning: "text-warning",
  danger: "text-danger",
};

export interface TextOptions<M, R, E, N, Tag extends string, C extends ReadonlyArray<unknown>> {
  readonly children: C;
  /** Use `caption` for hints, `label` for short labels, and `metadata` for nonessential details. Defaults to `body`. */
  readonly size?: TextSize | undefined;
  /** Defaults to `muted` for metadata and `ink` for other text. */
  readonly tone?: TextTone | undefined;
  /** Semibold, for a name or a total among other text. Labels are always semibold. */
  readonly strong?: boolean | undefined;
  /** Figures of equal width, for amounts and times that change or line up. */
  readonly numbers?: boolean | undefined;
  /**
   * The element to draw on, when a `p` isn't right: `h.span`, `h.time`, `h.li`
   * or a `p` with a `role`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
}

export const Text = <
  M,
  S,
  const C extends ReadonlyArray<View.Input<M, S>>,
  R = never,
  E = never,
  N = never,
  Tag extends string = string,
>(
  h: Html.H<M>,
  options: TextOptions<M, R, E, N, Tag, C>,
): View.Element<M, NoInfer<R | View.Requirements<C[number]>>> => {
  const { size = "body", tone = size === "metadata" ? "muted" : "ink" } = options;

  const classes = [
    "list-none text-start font-sans wrap-anywhere",
    sizes[size],
    tones[tone],
    options.strong === true || size === "label" ? "font-semibold" : "font-normal",
    options.numbers === true && "tabular-nums",
  ]
    .filter(Boolean)
    .join(" ");

  return View.build(
    options.element === undefined ? dress(h.p, classes) : dress(options.element, classes),
    options.children,
  );
};
