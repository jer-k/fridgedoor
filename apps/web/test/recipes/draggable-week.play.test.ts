// @vitest-environment happy-dom

import { BrowserHost } from "effect/ui/html";
import { Effect } from "effect";
import { assert, expect, it } from "@effect/vitest";
import { DraggableWeekCases } from "./draggable-week.cases.ts";

it.effect("moves the picked-up recurrence into the all-day row with keyboard drag controls", () =>
  Effect.gen(function* () {
    const container = document.createElement("div");
    document.body.append(container);
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));
    const example = DraggableWeekCases.week;
    yield* BrowserHost.mountEffect(example.component, example.props, container, { head: false });

    const [swim] = container.querySelectorAll<HTMLButtonElement>(
      '[data-dnd-item][aria-label$="Swim practice"]',
    );

    assert.isDefined(swim);
    const item = swim.getAttribute("data-dnd-item");
    expect(swim.getAttribute("data-calendar-occurrence")).toBe(item);
    expect(
      container.querySelector('[aria-label$="School calendar"]')?.hasAttribute("data-dnd-item"),
    ).toBe(false);
    expect(container.querySelectorAll('[data-dnd-item][aria-label$="Swim practice"]')).toHaveLength(
      3,
    );

    const destination = container.querySelector<HTMLElement>(
      '[data-dnd-zone="2026-11-01/all-day"]',
    );

    assert.isNotNull(destination);
    destination.getBoundingClientRect = () => DOMRect.fromRect({ width: 100, height: 44 });

    swim.focus();
    yield* Effect.promise(() => expect.poll(() => swim.getAttribute("tabindex")).toBe("0"));

    const press = (key: string) =>
      swim.dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          bubbles: true,
          cancelable: true,
        }),
      );

    press(" ");
    const status = container.querySelector('[role="status"]');
    yield* Effect.promise(() =>
      expect.poll(() => status?.textContent).toBe("Picked up Swim practice."),
    );

    press("ArrowRight");
    yield* Effect.promise(() => expect.poll(() => destination.getAttribute("data-over")).toBe(""));
    expect(document.activeElement).toBe(swim);
    press("Enter");
    yield* Effect.promise(() =>
      expect
        .poll(() =>
          container
            .querySelector('[aria-label="All day, Swim practice"]')
            ?.getAttribute("data-dnd-item"),
        )
        .toBe(item),
    );
    expect(container.querySelectorAll('[data-dnd-item][aria-label$="Swim practice"]')).toHaveLength(
      3,
    );
  }),
);
