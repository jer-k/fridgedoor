import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { MemberAvatarExample, namedMember, sampleMember } from "./member-avatar.cases.ts";

describe("MemberAvatar", () => {
  it.effect.each([
    { name: "  Celia   Jun Vale  ", initials: "CV" },
    { name: "‘e\u0301li’ O’Rourke", initials: "E\u0301O" },
    { name: "李明", initials: "李" },
    { name: "نور حداد", initials: "نح" },
    { name: "कृष्ण", initials: "कृ" },
    { name: "ßara Stern", initials: "SS" },
    { name: "👩🏽‍🌾", initials: "👩🏽‍🌾" },
    { name: "— …", initials: "?" },
    { name: "  ", initials: "?" },
  ])("renders $name with $initials and labels it with the name", ({ name, initials }) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MemberAvatarExample, { ...sampleMember, name });

      const avatar = HtmlLocator.role("img", {
        name: name.trim().replace(/\s+/gu, " ") || "Household member",
      });

      scene.expect(avatar).toHaveText(initials);
      scene.expect(avatar).toHaveAttributes({ dir: "auto", tabindex: false });
    }),
  );

  it.effect("keeps the initials decorative beside a visible name", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MemberAvatarExample, namedMember);

      scene.expect(HtmlLocator.role("img")).toBeAbsent();
      scene
        .expect(Locator.text("نح"))
        .toHaveAttributes({ "aria-hidden": "true", "aria-label": false });
      scene.expect(Locator.text("نور حداد")).toHaveCount(1);
    }),
  );

  it.effect("passes opaque hex colours through and uses the Orchard tint for other values", () =>
    Effect.gen(function* () {
      const avatar = HtmlLocator.role("img", { name: "Celia Vale" });

      const custom = yield* HtmlScene.make(MemberAvatarExample, {
        ...sampleMember,
        colour: " #a5D ",
      });

      const fallback = yield* HtmlScene.make(MemberAvatarExample, {
        ...sampleMember,
        colour: "#fff; color: black",
      });

      custom.expect(avatar).toHaveStyle({ "--fd-member-avatar-colour": "#a5D" });
      fallback.expect(avatar).toHaveStyle({ "--fd-member-avatar-colour": false });
    }),
  );
});
