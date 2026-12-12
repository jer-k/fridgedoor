// @vitest-environment happy-dom
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { afterEach, expect, it } from "@effect/vitest";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { MarqueeCases } from "./marquee.cases.ts";

const settle = Effect.promise(() => setImmediate());

const advance = (milliseconds: number) =>
  Effect.promise(() => vi.advanceTimersByTimeAsync(milliseconds)).pipe(Effect.andThen(settle));

const mountMarquee = Effect.fnUntraced(function* () {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame"] });
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  vi.spyOn(window, "matchMedia").mockReturnValue(reduce);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(240);

  const stopResize = vi.fn();
  const stopVisibility = vi.fn();

  let resized: (() => void) | undefined;

  let intersected:
    | ((entries: ReadonlyArray<{ readonly isIntersecting: boolean }>) => void)
    | undefined;

  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = stopResize;
      constructor(callback: NonNullable<typeof resized>) {
        resized = callback;
      }
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn();
      disconnect = stopVisibility;
      constructor(callback: NonNullable<typeof intersected>) {
        intersected = callback;
      }
    },
  );

  const container = document.createElement("main");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  const fixture = MarqueeCases.notices;
  yield* BrowserHost.mountEffect(fixture.component, fixture.props, container, { head: false });
  yield* settle;

  const viewport = container.querySelector<HTMLElement>('[role="region"]');
  const toggle = container.querySelector<HTMLButtonElement>("button");

  if (viewport === null || toggle === null) throw new Error("Marquee parts are missing");

  viewport.style.overflowX = "auto";
  resized?.();
  intersected?.([{ isIntersecting: true }]);
  yield* settle;

  return {
    viewport,
    toggle,
    click: Effect.sync(() => toggle.click()).pipe(Effect.andThen(settle)),
    resize: (width: number) =>
      Effect.sync(() => {
        clientWidth.mockReturnValue(width);
        resized?.();
      }).pipe(Effect.andThen(settle)),
    intersect: (isIntersecting: boolean) => intersected?.([{ isIntersecting }]),
    hide: (value: boolean) => {
      hidden.mockReturnValue(value);
      document.dispatchEvent(new Event("visibilitychange"));
    },
    reduce: (value: boolean) =>
      Effect.sync(() => {
        Object.defineProperty(reduce, "matches", { configurable: true, value });
        reduce.dispatchEvent(new Event("change"));
      }).pipe(Effect.andThen(settle)),
    stopResize,
    stopVisibility,
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.effect("reverses at the edge and stays put after a keyboard focus enters until resumed", () =>
  Effect.gen(function* () {
    const { viewport, toggle, click } = yield* mountMarquee();
    const offsets = vi.spyOn(viewport, "scrollLeft", "set");
    yield* advance(480);
    expect(offsets).toHaveBeenCalledWith(40);
    yield* advance(160);
    expect(viewport.scrollLeft).toBeLessThan(40);

    viewport.focus();
    toggle.focus();
    yield* settle;
    const held = viewport.scrollLeft;
    yield* advance(160);
    expect(viewport.scrollLeft).toBe(held);
    expect(toggle.textContent).toBe("Resume scrolling");

    yield* click;
    yield* advance(160);
    expect(viewport.scrollLeft).not.toBe(held);
    expect(toggle.textContent).toBe("Pause scrolling");
    expect(document.activeElement).toBe(toggle);

    yield* click;
    viewport.scrollLeft = 10;
    yield* advance(160);
    expect(viewport.scrollLeft).toBe(10);

    yield* click;
    yield* advance(160);
    expect(viewport.scrollLeft).not.toBe(10);
  }),
);

it.effect("preserves external scroll positions and ignores vertical wheel input", () =>
  Effect.gen(function* () {
    const { viewport, toggle, click } = yield* mountMarquee();
    yield* advance(100);
    const first = viewport.scrollLeft;
    viewport.dispatchEvent(new Event("scroll"));
    viewport.dispatchEvent(new WheelEvent("wheel", { deltaY: 20 }));
    yield* advance(100);
    expect(viewport.scrollLeft).toBeGreaterThan(first);
    expect(toggle.textContent).toBe("Pause scrolling");

    viewport.scrollLeft = 35;
    viewport.dispatchEvent(new Event("scroll"));
    yield* advance(160);
    expect(viewport.scrollLeft).toBe(35);
    expect(toggle.textContent).toBe("Resume scrolling");

    yield* click;
    viewport.dispatchEvent(new WheelEvent("wheel", { deltaX: 20 }));
    yield* advance(160);
    expect(viewport.scrollLeft).toBe(35);
    expect(toggle.textContent).toBe("Resume scrolling");
  }),
);

it.effect("stops when fitting, offscreen, hidden or reduced and cleans up on unmount", () =>
  Effect.gen(function* () {
    const play = yield* Effect.scoped(
      Effect.gen(function* () {
        const play = yield* mountMarquee();
        const { toggle, viewport } = play;
        yield* play.resize(240);
        expect(toggle.getAttribute("aria-disabled")).toBe("true");
        yield* advance(160);
        expect(viewport.scrollLeft).toBe(0);

        yield* play.resize(200);
        expect(toggle.hasAttribute("aria-disabled")).toBe(false);
        yield* advance(160);
        expect(viewport.scrollLeft).toBeGreaterThan(0);
        const held = viewport.scrollLeft;

        play.intersect(false);
        yield* advance(160);
        expect(viewport.scrollLeft).toBe(held);
        play.hide(true);
        play.intersect(true);
        yield* advance(160);
        expect(viewport.scrollLeft).toBe(held);

        yield* play.reduce(true);
        play.hide(false);
        yield* advance(160);
        expect(viewport.scrollLeft).toBe(held);
        expect(toggle.getAttribute("aria-disabled")).toBe("true");
        expect(viewport.tabIndex).toBe(0);

        yield* play.reduce(false);
        yield* advance(160);
        expect(viewport.scrollLeft).toBeGreaterThan(held);

        return play;
      }),
    );

    expect(play.stopResize).toHaveBeenCalledOnce();
    expect(play.stopVisibility).toHaveBeenCalledOnce();
    const held = play.viewport.scrollLeft;
    play.intersect(true);
    yield* advance(160);
    expect(play.viewport.scrollLeft).toBe(held);
  }),
);
