import type { MemberDetails } from "@fridgedoor/domain/members";
import type { Html } from "effect/ui/html";

export interface MemberAvatarOptions {
  readonly member: MemberDetails;
  readonly size?: "compact" | "touch" | "wall" | undefined;
  readonly decorative?: boolean | undefined;
}

const sizes = {
  inherit: {
    circle: "var(--fd-orchard-target-size)",
    text: "var(--fd-orchard-text-size)",
  },
  compact: {
    circle: "calc(1.75 * var(--fd-orchard-text-size))",
    text: "calc(0.8125 * var(--fd-orchard-text-size))",
  },
  touch: {
    circle: "var(--fd-orchard-touch-target)",
    text: "var(--fd-orchard-touch-text)",
  },
  wall: {
    circle: "var(--fd-orchard-wall-target)",
    text: "var(--fd-orchard-wall-text)",
  },
} as const;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

const hexColour = /^#(?:[\da-f]{3}|[\da-f]{6})$/iu;

const letterOrNumber = /[\p{Letter}\p{Number}]/u;

const emoji = /[\p{Extended_Pictographic}\p{Regional_Indicator}]/u;

function wordInitial(word: string) {
  for (const { segment } of graphemes.segment(word)) {
    if (letterOrNumber.test(segment)) {
      return graphemes.segment(segment.toUpperCase()).containing(0)?.segment;
    }
  }
}

function initialsFor(name: string) {
  const [first, ...rest] = name
    .split(/\s+/u)
    .map(wordInitial)
    .filter((initial) => initial !== undefined);

  if (first !== undefined) return first + (rest.at(-1) ?? "");

  for (const { segment } of graphemes.segment(name)) {
    if (emoji.test(segment)) return segment;
  }

  return "?";
}

export function MemberAvatar<M>(h: Html.H<M>, { member, size, decorative }: MemberAvatarOptions) {
  const name = member.name.trim();
  const colour = member.colour.trim();
  const dimensions = sizes[size ?? "inherit"];

  return h.span
    .class(
      "fd-member-avatar box-border inline-grid shrink-0 place-items-center rounded-full border border-line bg-member-tint align-middle font-sans leading-none whitespace-nowrap text-ink",
    )
    .attrs({
      "data-size": size,
      dir: "auto",
      role: decorative ? undefined : "img",
      "aria-label": decorative ? undefined : name || "Household member",
      "aria-hidden": decorative ? "true" : undefined,
    })
    .style({
      "--fd-ui-avatar-color": hexColour.test(colour) ? colour : undefined,
      inlineSize: dimensions.circle,
      blockSize: dimensions.circle,
      fontSize: dimensions.text,
      fontWeight: "700",
    })
    .children(initialsFor(name));
}
