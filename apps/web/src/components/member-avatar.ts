import type { MemberDetails } from "@fridgedoor/domain/calendar";
import type { Html } from "effect/ui/html";

/** The member's name and colour, plus optional sizing and accessibility settings. */
export interface MemberAvatarOptions {
  readonly member: MemberDetails;
  /** Defaults to the surrounding Orchard density. */
  readonly size?: "compact" | "touch" | "wall" | undefined;
  /** Use when nearby text already names the member or a control supplies its own label. */
  readonly decorative?: boolean | undefined;
}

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

/** Render an initials-only member marker with the full name as its accessible label. */
export function MemberAvatar<M>(h: Html.H<M>, { member, size, decorative }: MemberAvatarOptions) {
  const name = member.name.trim();
  const colour = member.colour.trim();

  return h.span
    .class("fd-member-avatar")
    .attrs({
      "data-size": size,
      dir: "auto",
      role: decorative ? undefined : "img",
      "aria-label": decorative ? undefined : name || "Household member",
      "aria-hidden": decorative ? "true" : undefined,
    })
    .style({ "--fd-member-avatar-colour": hexColour.test(colour) ? colour : undefined })
    .children(initialsFor(name));
}
