// @vitest-environment happy-dom
import { BrowserHost } from "effect/ui/html";
import { assert, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { vi } from "vitest";
import { MonthPagerCases } from "./paged-month.cases.ts";

const mountPoint = Effect.gen(function* () {
  const container = window.document.createElement("div");
  window.document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  return { container, window };
});

it.effect("accepts a touch swipe in a mounted MonthGrid and Pager composition", () =>
  Effect.gen(function* () {
    const example = MonthPagerCases.swipe;
    assert.isDefined(example);
    const { container, window } = yield* mountPoint;
    const observe = vi.spyOn(window.ResizeObserver.prototype, "observe");
    const width = vi.spyOn(window.HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        observe.mockRestore();
        width.mockRestore();
      }),
    );
    yield* BrowserHost.mountEffect(example.component, example.props, container, { head: false });
    const viewport = container.querySelector('[aria-label="Calendar months"]');
    assert.isNotNull(viewport);
    yield* Effect.promise(() => expect.poll(() => observe.mock.calls.length).toBe(1));

    const pointer = (type: string, clientX: number) =>
      viewport.dispatchEvent(
        new window.PointerEvent(type, {
          pointerId: 1,
          pointerType: "touch",
          isPrimary: true,
          button: 0,
          buttons: type === "pointerup" ? 0 : 1,
          clientX,
          clientY: 100,
          bubbles: true,
          cancelable: true,
        }),
      );

    pointer("pointerdown", 500);
    pointer("pointermove", 120);
    pointer("pointerup", 120);
    yield* Effect.promise(() =>
      expect
        .poll(() =>
          viewport.querySelector('[data-current] [role="grid"]')?.getAttribute("aria-label"),
        )
        .toBe("December 2026"),
    );
  }),
);

it.effect("accepts a keyboard month request and focuses the requested date on the new page", () =>
  Effect.gen(function* () {
    const { container, window } = yield* mountPoint;
    const example = MonthPagerCases.swipe;
    yield* BrowserHost.mountEffect(example.component, example.props, container, { head: false });

    const origin = container.querySelector<HTMLButtonElement>(
      '[data-current] [aria-label="Sunday, November 15, 2026"]',
    );

    assert.isNotNull(origin);
    origin.focus();
    origin.dispatchEvent(
      new window.KeyboardEvent("keydown", {
        key: "PageDown",
        bubbles: true,
        cancelable: true,
      }),
    );
    yield* Effect.promise(() =>
      expect
        .poll(() => window.document.activeElement?.getAttribute("aria-label"))
        .toBe("Tuesday, December 15, 2026"),
    );
  }),
);
