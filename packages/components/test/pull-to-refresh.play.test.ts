// @vitest-environment happy-dom

import { expect, it } from "@effect/vitest";
import { Effect, Exit, Schema, Scope } from "effect";
import { BrowserHost, Html } from "effect/ui/html";
import { PullToRefresh, PullToRefreshEvents, PullToRefreshProps } from "../src/pull-to-refresh.ts";

const Host = Html.component({
  name: "PullToRefreshHost",
  props: PullToRefreshProps,
  model: Schema.Null,
  message: PullToRefreshEvents,
  events: PullToRefreshEvents,
}).make({
  init: () => null,
  update: ($, event) => $.emit(event),
  view: (h) =>
    PullToRefresh(h, {
      props: h.props,
      onEmit: { RequestedRefresh: PullToRefreshEvents.RequestedRefresh },
      view: (pullToRefresh) =>
        pullToRefresh.root(h.div).children(
          pullToRefresh.refresh(h.button).children("Refresh"),
          pullToRefresh
            .viewport(h.div)
            .style({ overflowY: "auto" })
            .children(
              pullToRefresh.indicator(h.div).children("Pull"),
              h.p("Inventory"),
              h.button("Nested control"),
              h.div.style({ overflowY: "auto" }).class("nested-scroll").children(h.p("Notes")),
              h.div.attr("data-pull-to-refresh-ignore", "").children("Ignored"),
            ),
          pullToRefresh.announcer(h.p).children(pullToRefresh.refreshing ? "Refreshing" : ""),
        ),
    }),
});

const idle: PullToRefreshProps = { label: "Inventory", refreshing: false };

const flush = Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));

const mount = Effect.gen(function* () {
  const container = yield* Effect.acquireRelease(
    Effect.sync(() => document.body.appendChild(document.createElement("main"))),
    (container) => Effect.sync(() => container.remove()),
  );

  const events: Array<typeof PullToRefreshEvents.Type> = [];

  const scope = yield* Effect.acquireRelease(Scope.make(), (scope) =>
    Scope.close(scope, Exit.void),
  );

  const root = yield* BrowserHost.mountEffect(Host, idle, container, {
    head: false,
    onEmit: (event) => events.push(event),
  }).pipe(Effect.provideService(Scope.Scope, scope));

  yield* flush;

  const viewport = container.querySelector<HTMLElement>("[data-pull-to-refresh-viewport]")!;
  const refresh = container.querySelector<HTMLButtonElement>('[data-part="refresh"]')!;
  const nestedScroll = viewport.querySelector<HTMLElement>(".nested-scroll")!;
  Object.defineProperties(nestedScroll, {
    clientHeight: { value: 40 },
    scrollHeight: { value: 80 },
  });

  return { container, events, root, refresh, viewport, nestedScroll, scope };
});

const point = (target: EventTarget, clientX: number, clientY: number, identifier = 1) =>
  new Touch({ target, clientX, clientY, identifier });

const touch = (
  target: EventTarget,
  type: string,
  touches: Array<Touch>,
  changedTouches = touches,
  cancelable = true,
) =>
  target.dispatchEvent(
    new TouchEvent(type, { bubbles: true, cancelable, touches, changedTouches }),
  );

const start = (target: EventTarget) => touch(target, "touchstart", [point(target, 0, 10)]);

const move = (target: EventTarget, x: number, y: number) =>
  touch(target, "touchmove", [point(target, x, y)]);

const end = (target: EventTarget, y: number) =>
  touch(target, "touchend", [], [point(target, 0, y)]);

const pullOffset = (viewport: HTMLElement) =>
  viewport.style.getPropertyValue("--pull-to-refresh-offset");

it.effect("damps travel, disarms on retreat and requests exactly once on an armed release", () =>
  Effect.gen(function* () {
    const { viewport, events } = yield* mount;
    expect(start(viewport)).toBe(true);
    expect(move(viewport, 0, 14)).toBe(true);
    expect(move(viewport, 0, 42)).toBe(false);
    expect(pullOffset(viewport)).toBe("24px");
    expect(viewport.hasAttribute("data-armed")).toBe(false);
    expect(move(viewport, 0, 106)).toBe(false);
    expect(pullOffset(viewport)).toBe("48px");
    expect(viewport.hasAttribute("data-armed")).toBe(true);
    expect(move(viewport, 0, 58)).toBe(false);
    expect(viewport.hasAttribute("data-armed")).toBe(false);
    end(viewport, 58);
    expect(pullOffset(viewport)).toBe("");
    expect(viewport.hasAttribute("data-pulling")).toBe(false);
    yield* flush;
    expect(events).toEqual([]);

    start(viewport);
    move(viewport, 0, 154);
    yield* flush;
    expect(events).toEqual([]);
    end(viewport, 154);
    end(viewport, 154);
    yield* flush;
    expect(events).toEqual([PullToRefreshEvents.RequestedRefresh({ reason: "pull" })]);
    expect(viewport.hasAttribute("aria-busy")).toBe(false);
    expect(viewport.hasAttribute("data-pulling")).toBe(false);
  }),
);

it.effect("leaves scrolling, cross-axis pans, nested scrollers and controls alone", () =>
  Effect.gen(function* () {
    const { viewport, events, nestedScroll } = yield* mount;
    viewport.scrollTop = 40;
    start(viewport);
    viewport.scrollTop = 0;
    expect(move(viewport, 0, 154)).toBe(true);
    end(viewport, 154);

    for (const [x, y] of [
      [0, 0],
      [24, 20],
    ] as const) {
      start(viewport);
      expect(move(viewport, x, y)).toBe(true);
      expect(move(viewport, 0, 154)).toBe(true);
      end(viewport, 154);
    }

    for (const target of [
      viewport.querySelector("button")!,
      nestedScroll.querySelector("p")!,
      viewport.querySelector("[data-pull-to-refresh-ignore]")!,
    ]) {
      expect(start(target)).toBe(true);
      expect(move(target, 0, 154)).toBe(true);
      end(target, 154);
    }

    yield* flush;
    expect(events).toEqual([]);
    expect(pullOffset(viewport)).toBe("");
  }),
);

it.effect("cancels an armed pull on interruption, a second finger or a scroll", () =>
  Effect.gen(function* () {
    const { viewport, events, container } = yield* mount;

    const cancel = [
      () => touch(viewport, "touchcancel", []),
      () => window.dispatchEvent(new Event("blur")),
      () => touch(container, "touchstart", [point(viewport, 0, 154), point(container, 20, 30, 2)]),
      () => touch(viewport, "touchmove", [point(viewport, 0, 160)], [], false),
      () => {
        viewport.scrollTop = 10;
        viewport.dispatchEvent(new Event("scroll"));
        viewport.scrollTop = 0;
      },
    ];

    for (const interrupt of cancel) {
      start(viewport);
      expect(move(viewport, 0, 154)).toBe(false);
      interrupt();
      expect(viewport.hasAttribute("data-armed")).toBe(false);
      expect(pullOffset(viewport)).toBe("");
      expect(move(viewport, 0, 154)).toBe(true);
      end(viewport, 154);
    }

    start(viewport);
    move(viewport, 0, 154);
    start(viewport);
    expect(viewport.hasAttribute("data-armed")).toBe(false);
    expect(pullOffset(viewport)).toBe("");
    end(viewport, 10);

    yield* flush;
    expect(events).toEqual([]);
  }),
);

it.effect("follows controlled busy and disabled states and releases its DOM on close", () =>
  Effect.gen(function* () {
    const { viewport, events, root, refresh, scope } = yield* mount;
    const clicked = PullToRefreshEvents.RequestedRefresh({ reason: "button" });
    refresh.focus();
    expect(refresh.type).toBe("button");
    refresh.click();
    yield* flush;
    expect(events).toEqual([clicked]);

    start(viewport);
    move(viewport, 0, 154);
    root.setProps({ ...idle, refreshing: true });
    yield* flush;
    expect(viewport.getAttribute("aria-busy")).toBe("true");
    expect(pullOffset(viewport)).toBe("");
    expect(refresh.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(refresh);
    refresh.click();
    end(viewport, 154);

    root.setProps({ ...idle, disabled: true });
    yield* flush;
    expect(viewport.hasAttribute("aria-busy")).toBe(false);
    expect(refresh.getAttribute("aria-disabled")).toBe("true");
    refresh.click();
    start(viewport);
    expect(move(viewport, 0, 154)).toBe(true);
    end(viewport, 154);
    yield* flush;
    expect(events).toEqual([clicked]);

    root.setProps({ ...idle, threshold: 50 });
    yield* flush;
    expect(refresh.hasAttribute("aria-disabled")).toBe(false);
    refresh.click();
    yield* flush;
    expect(events).toEqual([clicked, clicked]);
    start(viewport);
    move(viewport, 0, 60);
    expect(viewport.hasAttribute("data-armed")).toBe(true);

    yield* Scope.close(scope, Exit.void);
    yield* flush;
    expect(pullOffset(viewport)).toBe("");
    expect(viewport.hasAttribute("data-pulling")).toBe(false);
    start(viewport);
    expect(move(viewport, 0, 154)).toBe(true);
    end(viewport, 154);
    yield* flush;
    expect(events).toEqual([clicked, clicked]);
  }),
);

it.effect("keeps page scrolling available when the viewport is not a scroll container", () =>
  Effect.gen(function* () {
    const { viewport, events } = yield* mount;
    viewport.style.overflowY = "visible";
    start(viewport);
    expect(move(viewport, 0, 154)).toBe(true);
    end(viewport, 154);
    yield* flush;
    expect(events).toEqual([]);
    expect(pullOffset(viewport)).toBe("");
  }),
);
