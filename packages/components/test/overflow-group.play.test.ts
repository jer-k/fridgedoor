// @vitest-environment happy-dom
import { afterEach, assert, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { BrowserHost } from "effect/ui/html";
import { vi } from "vitest";
import { OverflowGroupCases, narrowProps } from "./overflow-group.cases.ts";

afterEach(() => vi.restoreAllMocks());

it.effect("remeasures the row and children and releases its observers and queued frame", () =>
  Effect.gen(function* () {
    const example = OverflowGroupCases.narrow;
    const container = document.createElement("main");
    document.body.append(container);
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

    let available = narrowProps.width;

    const widths = new Map([
      ["Water", 90],
      ["Trail map", 110],
      ["First aid", 86],
      ["Flashlight", 104],
    ]);

    vi.spyOn(window.HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const part = this.dataset["part"];

      if (part === "root") return new DOMRect(0, 0, available, 44);

      if (part === "overflow") return new DOMRect(0, 0, 44, 44);

      return new DOMRect(0, 0, widths.get(this.textContent ?? "") ?? 0, 44);
    });

    const resize = window.ResizeObserver;
    const observed = vi.spyOn(resize.prototype, "observe");
    const unobserved = vi.spyOn(resize.prototype, "unobserve");
    const disconnectedSizes = vi.spyOn(resize.prototype, "disconnect");
    const disconnectedChildren = vi.spyOn(window.MutationObserver.prototype, "disconnect");
    let resized = () => {};

    vi.spyOn(window, "ResizeObserver").mockImplementation(
      class extends resize {
        constructor(callback: ResizeObserverCallback) {
          super(callback);
          resized = () => callback([], this);
        }
      },
    );

    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => {
      frameId += 1;
      frames.set(frameId, frame);

      return frameId;
    });

    const cancelled = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
      frames.delete(id);
    });

    const measure = () => {
      expect(frames.size).toBe(1);
      const pending = frames.entries().next().value;
      assert.isDefined(pending);

      const [id, frame] = pending;
      frames.delete(id);
      frame(0);
    };

    yield* Effect.scoped(
      Effect.gen(function* () {
        const mount = yield* BrowserHost.mountEffect(example.component, example.props, container, {
          head: false,
        });

        const group = container.querySelector<HTMLElement>("[data-overflow-group]");
        const status = group?.querySelector('[role="status"]');
        const trailMap = group?.querySelectorAll("button")[1];
        const lastItem = group?.querySelectorAll('[data-part="item"]')[3];
        assert.isDefined(trailMap);
        assert.isDefined(lastItem);
        expect(observed).toHaveBeenCalledTimes(6);
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("2 more items"));

        trailMap.focus();
        available = 236;
        resized();
        resized();
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("3 more items"));
        expect(document.activeElement).toBe(group);
        expect(trailMap.closest('[data-part="item"]')?.hasAttribute("inert")).toBe(true);

        widths.set("Trail map", 70);
        resized();
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("2 more items"));
        expect(group?.querySelectorAll("button")[1]).toBe(trailMap);
        expect(trailMap.closest('[data-part="item"]')?.hasAttribute("inert")).toBe(false);

        mount.setProps({ ...narrowProps, items: narrowProps.items.slice(0, 3), gap: 32 });
        yield* Effect.promise(() => expect.poll(() => unobserved.mock.calls.length).toBe(1));
        expect(unobserved).toHaveBeenCalledWith(lastItem);
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("2 more items"));

        resized();
        expect(frames.size).toBe(1);
      }),
    );

    expect(disconnectedSizes).toHaveBeenCalledOnce();
    expect(disconnectedChildren).toHaveBeenCalledOnce();
    expect(cancelled).toHaveBeenCalledWith(frameId);
    expect(frames.size).toBe(0);
  }),
);
