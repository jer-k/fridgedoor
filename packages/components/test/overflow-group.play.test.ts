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
      ["Compass", 78],
    ]);

    const computedStyle = window.getComputedStyle.bind(window);
    vi.spyOn(window, "getComputedStyle").mockImplementation((element) => {
      const part = element.getAttribute("data-part");
      const id = element.getAttribute("data-overflow-id");
      let width = id === null ? undefined : widths.get(id);

      if (part === "root") width = available + 8;

      if (part === "overflow") width = 44;

      if (width === undefined) return computedStyle(element);

      const style = document.createElement("div").style;
      style.width = `${width}px`;

      if (part === "root") {
        style.boxSizing = "border-box";
        style.paddingLeft = "4px";
        style.paddingRight = "4px";
      }

      return style;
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
        const status = group?.querySelector('[data-part="status"]');
        const trailMap = group?.querySelectorAll("button")[1];
        const trailMapItem = trailMap?.closest('[data-part="item"]');
        const lastItem = group?.querySelectorAll('[data-part="item"]')[3];
        assert.isDefined(trailMap);
        assert.isNotNull(trailMapItem);
        assert.isDefined(lastItem);
        expect(status?.hasAttribute("aria-live")).toBe(false);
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
        expect(trailMapItem?.hasAttribute("inert")).toBe(true);

        measure();
        widths.set("Trail map", 70);
        trailMap.style.inlineSize = "70px";
        yield* Effect.promise(() => expect.poll(() => frames.size).toBe(1));
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("2 more items"));
        expect(group?.querySelectorAll("button")[1]).toBe(trailMap);
        expect(trailMapItem?.hasAttribute("inert")).toBe(false);

        trailMap.focus();
        mount.setProps({ ...narrowProps, items: ["Compass", ...narrowProps.items] });
        yield* Effect.promise(() => expect.poll(() => observed.mock.calls.length).toBe(7));
        expect(document.activeElement).toBe(trailMap);
        expect(trailMapItem?.hasAttribute("inert")).toBe(false);
        measure();
        yield* Effect.promise(() =>
          expect.poll(() => trailMapItem?.hasAttribute("inert")).toBe(true),
        );
        expect(document.activeElement).toBe(group);
        expect(group?.querySelector('[data-overflow-id="Compass"]')?.hasAttribute("inert")).toBe(
          false,
        );

        mount.setProps({ ...narrowProps, items: narrowProps.items.slice(0, 3), gap: 32 });
        yield* Effect.promise(() => expect.poll(() => unobserved.mock.calls.length).toBe(2));
        expect(unobserved).toHaveBeenCalledWith(lastItem);
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("2 more items"));

        available = 44;
        resized();
        measure();
        yield* Effect.promise(() => expect.poll(() => status?.textContent).toBe("3 more items"));
        expect(group?.querySelectorAll('[data-part="item"][inert]')).toHaveLength(3);

        mount.setProps({ ...narrowProps, items: [] });
        yield* Effect.promise(() => expect.poll(() => unobserved.mock.calls.length).toBe(5));
        measure();
        expect(status?.textContent).toBe("");
        expect(group?.querySelector<HTMLElement>('[data-part="overflow"]')?.style.visibility).toBe(
          "hidden",
        );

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
