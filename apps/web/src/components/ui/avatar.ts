import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./avatar.css";

const base =
  "box-border m-0 inline-grid shrink-0 place-items-center rounded-pill border border-line p-0 align-middle font-sans font-semibold leading-none whitespace-nowrap text-ink not-italic";

const sizes = {
  small: { circle: "fd-ui-avatar-small", initials: "text-caption" },
  medium: { circle: "fd-ui-avatar-medium", initials: "text-body" },
};

/**
 * The avatar's role: `small` sits in a line of text or a list row, `medium`
 * stands on its own. `medium` is the size of a touch target, and grows with
 * the initials where a wide wall screen has larger text.
 */
export type AvatarSize = keyof typeof sizes;

/** Who an avatar stands for and how it appears. Density tokens size it. */
export interface AvatarOptions {
  /** The person's full name, which gives the initials and the accessible name. */
  readonly name: string;
  /** The person's three or six digit hex color. Anything else uses the accent color. */
  readonly color?: string | undefined;
  readonly size?: AvatarSize | undefined;
  /** Use when nearby text already names the person. */
  readonly decorative?: boolean | undefined;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const hexColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/iu;

const letterOrNumber = /[\p{Letter}\p{Number}]/u;

const emoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

const wordInitial = (word: string) => {
  for (const { segment } of graphemes.segment(word)) {
    if (letterOrNumber.test(segment)) {
      return graphemes.segment(segment.toUpperCase()).containing(0)?.segment;
    }
  }
};

const initialsFor = (name: string) => {
  const [first, ...rest] = name
    .split(/\s+/u)
    .map(wordInitial)
    .filter((initial) => initial !== undefined);

  if (first !== undefined) return first + (rest.at(-1) ?? "");

  for (const { segment } of graphemes.segment(name)) {
    if (emoji.test(segment)) return segment;
  }

  return "?";
};

/**
 * A round marker for a household member: their initials on a soft tint of
 * their color. Use it where a person owns or is assigned something. It is not
 * pressable; wrap it in a control to make a choice of it.
 */
export const Avatar = <M>(h: Html.H<M>, options: AvatarOptions): View.Element<M> => {
  const name = options.name.trim();
  const color = options.color?.trim() ?? "";
  const size = sizes[options.size ?? "medium"];
  const decorative = options.decorative === true;

  return View.build(
    h.span
      .class(`fd-ui-avatar ${base} ${size.circle}`)
      .attrs({
        role: decorative ? undefined : "img",
        "aria-label": decorative ? undefined : name || "Household member",
        "aria-hidden": decorative ? "true" : undefined,
      })
      .style({ "--fd-ui-avatar-color": hexColor.test(color) ? color : undefined }),
    [h.span.class(size.initials).attr("dir", "auto").children(initialsFor(name))],
  );
};
