import { it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HtmlLocator, HtmlPlay, TestImages } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { AvatarExample } from "./avatar.cases.ts";

it.effect(
  "shows initials until the current photo loads and restores them if its replacement fails",
  () =>
    Effect.gen(function* () {
      const name = "Kit Alvarez";
      const src = "/kit.jpg";
      const play = yield* HtmlPlay.make(AvatarExample, { name, src });
      const avatar = HtmlLocator.role("img", { name });
      const photo = Locator.tag("img");

      yield* play.expect(avatar).toHaveText("KA");
      yield* play.expect(photo).toBeAbsent();
      yield* TestImages.load({ src });
      yield* play.expect(photo).toHaveAttributes({ src, alt: "" });
      yield* play.expect(avatar).toHaveText("");

      const replacement = "/replacement.jpg";

      play.root.setProps({ name, src: replacement });
      yield* play.expect(avatar).toHaveText("KA");
      yield* play.expect(photo).toBeAbsent();
      yield* TestImages.fail({ src: replacement });
      yield* play.expect(avatar).toHaveText("KA");
      yield* play.expect(photo).toBeAbsent();
    }).pipe(Effect.provide(Layer.merge(TestHost.layer(), TestImages.layer))),
);
