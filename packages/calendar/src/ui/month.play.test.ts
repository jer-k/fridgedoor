// @vitest-environment happy-dom
import { BrowserHost } from "@effect/ui/html";
import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { vi } from "vitest";
import { Window } from "happy-dom";
import { MiniMonthCases } from "./mini-month.cases.ts";
import { MonthPagerCases } from "./month-pager.cases.ts";
import { MonthCases } from "./month.cases.ts";

const day = (name: string) => HtmlLocator.role("button", { name });

it.layer(TestHost.layer())("Calendar interaction", (it) => {
  it.effect("pages the mini-month with native controls and accepts a selected day", () =>
    Effect.gen(function* () {
      const example = MiniMonthCases["busy-days"];
      assert.isDefined(example);
      const play = yield* HtmlPlay.fromCase(example);

      yield* play.click(day("Next month"));
      yield* play.expect(HtmlLocator.role("grid", { name: "December 2026" })).toExist();
      yield* play.click(day("Wednesday, December 2, 2026"));
      yield* play.expect(Locator.attr("aria-selected", "true")).toExist();
      yield* play.click(day("Previous month"));
      yield* play.expect(HtmlLocator.role("grid", { name: "November 2026" })).toExist();
    }),
  );
});

const mountPoint = Effect.gen(function* () {
  const window = new Window();
  const container = window.document.createElement("div");
  window.document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.promise(() => window.happyDOM.close()));

  return { container, window };
});

it.effect("moves date focus and restores it after accepting a month request", () =>
  Effect.gen(function* () {
    const example = MonthCases.empty;
    assert.isDefined(example);
    const { container, window } = yield* mountPoint;
    yield* BrowserHost.mountEffect(example.component, example.props, container, { head: false });
    const sunday = container.querySelector('[aria-label="Sunday, November 1, 2026"]');
    assert.instanceOf(sunday, window.HTMLButtonElement);
    sunday.focus();
    sunday.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    yield* Effect.promise(() =>
      expect
        .poll(() => window.document.activeElement?.getAttribute("aria-label"))
        .toBe("Monday, November 2, 2026"),
    );
    window.document.activeElement?.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true }),
    );
    yield* Effect.promise(() =>
      expect
        .poll(() => window.document.activeElement?.getAttribute("aria-label"))
        .toBe("Wednesday, December 2, 2026"),
    );
  }),
);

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
