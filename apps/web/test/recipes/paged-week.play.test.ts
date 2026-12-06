// @vitest-environment happy-dom
import { BrowserHost } from "effect/ui/html";
import { assert, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { WeekPagerCases } from "./paged-week.cases.ts";

it.effect("keeps the equivalent weekday and slot focused through repeated week paging", () =>
  Effect.gen(function* () {
    const { document } = window;
    const container = document.createElement("div");
    document.body.append(container);
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

    const example = WeekPagerCases["time-grid"];
    yield* BrowserHost.mountEffect(example.component, example.props, container, { head: false });

    const slotLabel = (day: number) => `10:30 AM, Monday, November ${day}, 2026`;

    const origin = container.querySelector<HTMLButtonElement>(
      `[data-current] [aria-label="${slotLabel(2)}"]`,
    );

    assert.isNotNull(origin);
    origin.focus();

    for (const [key, day] of [
      ["PageDown", 9],
      ["PageDown", 16],
      ["PageUp", 9],
    ] as const) {
      document.activeElement?.dispatchEvent(
        new window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
      );
      yield* Effect.promise(() =>
        expect.poll(() => document.activeElement?.getAttribute("aria-label")).toBe(slotLabel(day)),
      );
    }
  }),
);
