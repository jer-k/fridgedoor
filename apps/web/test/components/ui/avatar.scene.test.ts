/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Avatar } from "../../../src/components/ui/avatar.ts";
import { avatarExamples, AvatarExample } from "./avatar.cases.ts";

const image = HtmlLocator.role("img");

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Avatar(h, { name: "Kit", class: "wide" });
  // @ts-expect-error: there is no className option.
  Avatar(h, { name: "Kit", className: "wide" });
  // @ts-expect-error: there is no style option.
  Avatar(h, { name: "Kit", style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no third size.
  Avatar(h, { name: "Kit", size: "large" });
  // @ts-expect-error: a finished element takes no classes.
  Avatar(h, { name: "Kit" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Avatar(h, { name: "Kit" }).style({ inlineSize: "100%" });
};

describe("Avatar", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect.each([
    { name: "  Celia   Jun Vale  ", initials: "CV" },
    { name: "Kit", initials: "K" },
    { name: "q", initials: "Q" },
    { name: "Maya Williams", initials: "MW" },
    { name: "‘e\u0301li’ O’Rourke", initials: "E\u0301O" },
    { name: "李明", initials: "李" },
    { name: "نور حداد", initials: "نح" },
    { name: "कृष्ण", initials: "कृ" },
    { name: "ßara Stern", initials: "SS" },
    { name: "👩🏽‍🌾", initials: "👩🏽‍🌾" },
    { name: "🇳🇿", initials: "🇳🇿" },
    { name: "Kit 🦊", initials: "K" },
    { name: "— …", initials: "?" },
    { name: "  ", initials: "?" },
    { name: "", initials: "?" },
  ])("draws $name as $initials and names it in full", ({ name, initials }) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(AvatarExample, { name });

      const avatar = HtmlLocator.role("img", {
        name: name.trim().replace(/\s+/gu, " ") || "Household member",
      });

      scene.expect(avatar).toHaveText(initials);
      scene.expect(Locator.attr("dir", "auto")).toHaveText(initials);
      scene.expect(avatar).toHaveAttributes({ "aria-hidden": false, tabindex: false });
    }),
  );

  it.effect("is hidden and unnamed when decorative", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(AvatarExample, avatarExamples["beside-name"].props);

      scene.expect(image).toBeAbsent();
      scene
        .expect(Locator.className("fd-ui-avatar"))
        .toHaveAttributes({ "aria-hidden": "true", "aria-label": false, role: false });
    }),
  );

  it.effect("sizes by role and keeps initials at caption size or larger", () =>
    Effect.gen(function* () {
      const medium = yield* HtmlScene.make(AvatarExample, avatarExamples.medium.props);
      const small = yield* HtmlScene.make(AvatarExample, avatarExamples.small.props);

      medium.expect(image).toHaveAttribute("class", /size-avatar-medium/);
      medium.expect(Locator.text("KA")).toHaveAttribute("class", "text-body");
      small.expect(image).toHaveAttribute("class", /size-avatar-small/);
      small.expect(Locator.text("KA")).toHaveAttribute("class", "text-caption");
    }),
  );

  it.effect.each([
    { color: " #a5D ", applied: "#a5D" },
    { color: "#ba5c46", applied: "#ba5c46" },
    { color: "#fff; color: black", applied: false as const },
    { color: "#ba5c4680", applied: false as const },
    { color: "tomato", applied: false as const },
    { color: "", applied: false as const },
  ])("applies only an opaque hex color from '$color'", ({ color, applied }) =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(AvatarExample, { name: "Kit", color });

      scene.expect(image).toHaveStyle({ "--fd-ui-avatar-color": applied });
    }),
  );
});
