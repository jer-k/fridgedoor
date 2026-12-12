import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { StatusBadgeExample } from "./status-badge.cases.ts";

const badge = Locator.attr("class", "fd-status-badge");

const marker = Locator.attr("class", "fd-status-badge-marker");

it.effect("renders status as plain text with a decorative marker", () =>
  Effect.gen(function* () {
    const label = "Sync paused <retry later>";

    const scene = yield* HtmlScene.make(StatusBadgeExample, {
      label,
      tone: "warning",
      marker: true,
    });

    scene.expect(Locator.tag("bdi")).toHaveText(label);
    scene.expect(badge).toHaveAttributes({
      "data-tone": "warning",
      role: false,
      "aria-live": false,
      tabindex: false,
    });
    scene.expect(marker).toHaveAttributes({ "aria-hidden": "true" });
    scene.expect(marker).toHaveText("");
  }),
);

it.effect("keeps the label visible with no marker or tone specified", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(StatusBadgeExample, { label: "Waiting to sync" });

    scene.expect(badge).toHaveText("Waiting to sync");
    scene.expect(badge).toHaveAttributes({ "data-tone": false });
    scene.expect(marker).toBeAbsent();
  }),
);
