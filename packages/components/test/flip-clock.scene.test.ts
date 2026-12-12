import { Effect } from "effect";
import { Subscription } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { it } from "@effect/vitest";
import { FlipClockNoDeps } from "../src/flip-clock.ts";
import { FlipClockMessage } from "../src/flip-clock-state.ts";
import { FlipClockMarkup } from "./flip-clock.cases.ts";

it.effect("exposes one silent time label and drops outgoing digits under reduced motion", () =>
  Effect.gen(function* () {
    const s = yield* HtmlScene.make(
      FlipClockNoDeps,
      { label: "Tokyo", locale: "ar-EG", timeZone: "Asia/Tokyo", hour12: false, showSeconds: true },
      { elements: Html.vocabulary, view: (clock, h) => FlipClockMarkup(h, clock) },
    );

    const now = Date.parse("2026-12-01T15:00:00Z");
    const key = Subscription.keyOf("clock", 1_000);
    const query = "(prefers-reduced-motion: reduce)";
    s.visibility(true).subscription(
      key,
      FlipClockMessage.SampledTime({ now, previous: now - 1_000 }),
    );

    s.expect(Locator.attr("role", "timer")).toHaveAttributes({
      "aria-label": "Tokyo, ٠٠:٠٠:٠٠",
      "aria-live": "off",
      tabindex: false,
    });
    const hidden = Locator.attr("aria-hidden", "true");
    s.expect(Locator.and(Locator.attr("data-part", "digit"), hidden)).toHaveCount(6);
    s.expect(Locator.and(Locator.attr("data-part", "literal"), hidden)).toHaveCount(2);
    s.expect(Locator.attr("role", "status")).toHaveCount(0);
    s.expect(Locator.attr("data-from")).toHaveCount(6);

    s.mediaQuery(query, true).subscription(
      key,
      FlipClockMessage.SampledTime({ now: now + 1_000, previous: now }),
    );
    s.expect(Locator.attr("role", "timer")).toHaveText("٠٠:٠٠:٠١");
    s.expect(Locator.attr("data-from")).toHaveCount(0);
  }),
);
