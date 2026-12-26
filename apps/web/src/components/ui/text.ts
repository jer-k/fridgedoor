import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { dress } from "./internal/piece.ts";

/** How large text is drawn. */
export type TextSize = "body" | "caption";

/** What color text is, by what it means. */
export type TextTone = "ink" | "muted" | "accent" | "warning" | "danger";

/** Every size, for showcases and controls. */
export const textSizes: ReadonlyArray<TextSize> = ["body", "caption"];

/** Every tone, for showcases and controls. */
export const textTones: ReadonlyArray<TextTone> = ["ink", "muted", "accent", "warning", "danger"];

const sizes: Record<TextSize, string> = {
  body: "text-body",
  caption: "text-caption",
};

const tones: Record<TextTone, string> = {
  ink: "text-ink",
  muted: "text-muted",
  accent: "text-accent",
  warning: "text-warning",
  danger: "text-danger",
};

/** What a piece of text says. There is no way to add classes or styles. */
export interface TextOptions<M, R, E, N, Tag extends string, C extends ReadonlyArray<unknown>> {
  /** The words, with any inline elements among them. */
  readonly children: C;
  /** Use `caption` for second lines and hints. Defaults to `body`. */
  readonly size?: TextSize | undefined;
  /** Never let color alone say what the words don't. Defaults to `ink`. */
  readonly tone?: TextTone | undefined;
  /** Semibold, for a name or a total among other text. */
  readonly strong?: boolean | undefined;
  /** Figures of equal width, for amounts and times that change or line up. */
  readonly numbers?: boolean | undefined;
  /**
   * The element to draw on, when a `p` isn't right: `h.span`, `h.time`, `h.li`
   * or a `p` with a `role`. Give it no class or style.
   */
  readonly element?: Html.Element<M, R, E, N, Tag> | undefined;
}

/** Text in the library's sizes and colors. Long words break rather than overflow. */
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
  const classes = [
    "max-w-full list-none text-start font-sans wrap-break-word",
    sizes[options.size ?? "body"],
    tones[options.tone ?? "ink"],
    options.strong === true ? "font-semibold" : "font-normal",
    options.numbers === true && "tabular-nums",
  ]
    .filter(Boolean)
    .join(" ");

  return View.build(
    options.element === undefined ? dress(h.p, classes) : dress(options.element, classes),
    options.children,
  );
};
