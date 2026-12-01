import { Html } from "@effect/ui/html";
import { HtmlScene } from "@effect/ui/html/testing";
import { Dialog, DialogEvents } from "@effect/ui-kit";
import { Locator } from "@effect/ui/testing";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { galleryProps } from "./lightbox.cases.ts";
import { LightboxNoDeps } from "../src/lightbox.ts";

it.effect(
  "draws native triggers while closed and ignores a Dialog request without a known trigger",
  () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(LightboxNoDeps, galleryProps, {
        elements: Html.vocabulary,
        view: (lightbox, h) =>
          h.div.children(
            lightbox.trigger("Dunes")(h.button).children("Dunes"),
            lightbox.trigger("Glacier")(h.button).children("Glacier"),
            lightbox.root(h.dialog),
          ),
      });

      const triggers = Locator.attr("data-part", "trigger");
      s.expect(triggers).toHaveCount(2);
      s.expect(Locator.attr("aria-haspopup", "dialog")).toHaveCount(2);
      s.expect(Locator.attr("aria-expanded", "false")).toHaveCount(2);
      s.expect(Locator.attr("data-final-focus")).toHaveCount(1);
      s.expect(Locator.attr("aria-label", "Family photos")).toHaveCount(0);
      s.childEmit(Dialog, DialogEvents.RequestedOpen({ triggerId: null }));
      s.expect(triggers).toHaveCount(2);
    }),
);
