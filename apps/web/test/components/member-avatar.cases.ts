import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { MemberAvatar } from "../../src/components/member-avatar.ts";

export const sampleMember = { name: "Celia Vale", colour: "#ba5c46" };

export const namedMember = { name: "نور حداد", colour: "#3979a8", decorative: true };

export const MemberAvatarExample = Html.component({
  name: "MemberAvatarExample",
  props: Schema.Struct({
    name: Schema.String,
    colour: Schema.String,
    size: Schema.optional(Schema.Literals(["compact", "touch", "wall"])),
    decorative: Schema.optional(Schema.Boolean),
    density: Schema.optional(Schema.Literal("wall")),
  }),
  model: Schema.Null,
  message: Schema.Never,
}).make({
  init: () => null,
  update: {},
  view: (h) => {
    const { name, colour, size, decorative, density } = h.props;

    return h.div
      .class(
        "member-avatar-example box-border inline-flex max-w-full min-w-0 items-center gap-[var(--fd-orchard-gap)] rounded-card border border-line bg-surface p-[var(--fd-orchard-gap)] font-sans text-body font-semibold text-ink wrap-anywhere",
      )
      .attr("data-density", density)
      .children(
        MemberAvatar(h, { member: { name, colour }, size, decorative }),
        decorative ? h.span.attr("dir", "auto").children(name.trim() || "Household member") : null,
      );
  },
});

export const MemberAvatarCases = Case.make(MemberAvatarExample, {
  standalone: { props: sampleMember },
  "with-name": { props: namedMember },
  compact: { props: { ...sampleMember, size: "compact" } },
  touch: { props: { ...sampleMember, size: "touch" } },
  "explicit-wall": { props: { ...sampleMember, size: "wall" } },
  "unspaced-name": { props: { name: "李明", colour: "#27634c" } },
  wall: { props: { name: "李明", colour: "#27634c", density: "wall" } },
  emoji: { props: { name: "👩🏽‍🌾", colour: "#78410f" } },
  fallback: { props: { name: " ", colour: "" } },
  "deep-colour": { props: { ...sampleMember, colour: "#000" } },
  "pale-colour": { props: { ...sampleMember, colour: "#fff" } },
});
