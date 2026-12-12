import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { MemberAvatar } from "../../src/components/member-avatar.ts";
import "./member-avatar.cases.css";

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

    return h.section
      .class("member-avatar-example")
      .attrs({ "aria-label": "Member avatar", "data-density": density })
      .children(
        MemberAvatar(h, { member: { name, colour }, size, decorative }),
        decorative ? h.span.attr("dir", "auto").children(name.trim() || "Household member") : null,
      );
  },
});

export const MemberAvatarCases = Case.make(MemberAvatarExample, {
  standalone: { props: sampleMember },
  "with-name": { props: namedMember },
  wall: { props: { name: "李明", colour: "#27634c", density: "wall" } },
  fallback: { props: { name: " ", colour: "" } },
  "deep-colour": { props: { ...sampleMember, colour: "#000" } },
  "pale-colour": { props: { ...sampleMember, colour: "#fff" } },
});
