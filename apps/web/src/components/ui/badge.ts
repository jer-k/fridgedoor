import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { Icon, type IconGlyph } from "./icon.ts";

const base =
  "box-border m-0 inline-flex h-fit w-fit max-w-full items-start gap-icon rounded-card border-0 py-1 pe-2.5 text-start font-sans text-caption font-semibold tabular-nums";

const tones = {
  neutral: "bg-fill text-ink",
  accent: "bg-accent-surface text-accent",
  warning: "bg-warning-surface text-warning",
  danger: "bg-danger-surface text-danger",
};

/**
 * What a badge's text says about its subject. Use `neutral` for facts and
 * counts, `accent` for done or on track, `warning` for late or needing
 * attention soon, and `danger` for failed, or overdue in a way that matters.
 */
export type BadgeTone = keyof typeof tones;

/** Every badge tone, for showcases and controls. */
export const badgeTones: ReadonlyArray<BadgeTone> = ["neutral", "accent", "warning", "danger"];

/**
 * What a badge says. The label has to carry the meaning by itself, since
 * color and icon only support it. There is no way to add classes or styles.
 */
export interface BadgeOptions {
  /** The visible text, such as "Done", "Late" or "3 left". */
  readonly label: string;
  /** Defaults to `neutral`. */
  readonly tone?: BadgeTone | undefined;
  /** A decorative icon before the label. */
  readonly icon?: IconGlyph | undefined;
}

/**
 * A short label keeps its natural width on one line, even beside a long
 * neighbor. A longer one may wrap, and a very long unbroken word may break
 * anywhere.
 */
const sizing = (label: string) => {
  if (label.length <= 20) return { badge: "shrink-0", text: "min-w-0" };

  return {
    badge: "min-w-0",
    text: /\S{20}/u.test(label) ? "min-w-0 wrap-anywhere" : "min-w-0 wrap-break-word",
  };
};

/**
 * A short status or count beside something, such as "Done" or "Late". It can't
 * be pressed, so use a `Button` for anything that acts.
 */
export const Badge = <M>(h: Html.H<M>, options: BadgeOptions): View.Element<M> => {
  const { icon, label } = options;
  const size = sizing(label);

  return View.build(
    h.span.class(
      `${base} ${size.badge} ${tones[options.tone ?? "neutral"]} ${icon === undefined ? "ps-2.5" : "ps-2"}`,
    ),
    [
      icon !== undefined &&
        h.span.class("flex h-lh shrink-0 items-center").children(Icon(h, { icon, size: 1.1 })),
      h.bdi.class(size.text).children(label),
    ],
  );
};
