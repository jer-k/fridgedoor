// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import { Effect, Exit, Scheduler, Schema, Scope } from "effect";
import { BrowserHost, Html } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { DashboardGrid, DashboardGridEvents, DashboardGridProps } from "../src/dashboard-grid.ts";

const Client = Html.component({
  name: "DashboardGridTestClient",
  props: DashboardGridProps,
  model: Schema.Array(DashboardGridEvents),
  message: DashboardGridEvents,
}).make({
  init: () => [],
  update: ($, event) => [...$.model, event],
  view: (h) =>
    DashboardGrid(h, {
      props: h.props,
      onEmit: { RequestedSpan: DashboardGridEvents.RequestedSpan },
      view: (grid) =>
        grid
          .root(h.section.style({ maxInlineSize: "900px" }))
          .children(
            grid.widgets.map(({ id, span, item, narrower, wider, spanStatus }) =>
              item(
                h.article.key(id).attr("aria-label", id).style({ minBlockSize: "40px" }),
              ).children(
                narrower(h.button, `Narrow ${id}`).children("−"),
                wider(h.button, `Widen ${id}`).children("+"),
                spanStatus(h.p).children(String(span)),
              ),
            ),
          ),
    }),
});

const props: DashboardGridProps = {
  widgets: [
    { id: "A", span: 2, maxSpan: 3 },
    { id: "B", span: 4, minSpan: 3 },
    { id: "C", span: 1, minSpan: 2, maxSpan: 2 },
  ],
};

const settle = Effect.promise(() => setImmediate());

const mountGrid = Effect.fnUntraced(function* () {
  const container = document.createElement("main");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  let notify: ResizeObserverCallback | undefined;
  let target: Element | undefined;

  const observer = {
    observe: vi.fn((element: Element) => {
      target = element;
    }),
    unobserve: vi.fn(),
    disconnect: vi.fn(),
  };

  const observe = vi.spyOn(window, "ResizeObserver").mockImplementation(function (callback) {
    notify = callback;

    return observer;
  });

  yield* Effect.addFinalizer(() => Effect.sync(() => observe.mockRestore()));

  const scope = yield* Scope.fork(yield* Effect.scope);

  const root = yield* BrowserHost.mountEffect(Client, props, container, { head: false }).pipe(
    Effect.provideService(Scope.Scope, scope),
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
  );

  yield* settle;

  const find = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const element = container.querySelector<T>(selector);
    assert.isNotNull(element);

    return element;
  };

  return {
    find,
    observer,
    events: root.model,
    measure: (inlineSize: number) =>
      Effect.sync(() => {
        assert.isDefined(target);
        assert.isDefined(notify);
        const size = { inlineSize, blockSize: 10 };

        notify(
          [
            {
              target,
              contentBoxSize: [size],
              borderBoxSize: [size],
              devicePixelContentBoxSize: [size],
              contentRect: DOMRect.fromRect({ width: inlineSize + 50, height: 10 }),
            },
          ],
          observer,
        );
      }).pipe(Effect.andThen(settle)),
    setProps: (next: DashboardGridProps) =>
      Effect.sync(() => root.setProps(next)).pipe(Effect.andThen(settle)),
    close: Scope.close(scope, Exit.void).pipe(Effect.andThen(settle)),
  };
});

it.effect("fits tracks using the content box, clamps spans and responds to live props", () =>
  Effect.gen(function* () {
    const grid = yield* mountGrid();
    const root = grid.find("[data-dashboard-grid]");
    const a = grid.find('[aria-label="A"]');
    const b = grid.find('[aria-label="B"]');
    const c = grid.find('[aria-label="C"]');

    expect(root.dataset["columns"]).toBe("1");
    expect(grid.observer.observe).toHaveBeenCalledExactlyOnceWith(root);
    expect(root.style.maxInlineSize).toBe("900px");
    expect(a.style.minBlockSize).toBe("40px");
    expect(b.dataset["span"]).toBe("1");

    yield* grid.measure(835.75);
    expect(root.dataset["columns"]).toBe("3");
    expect(a.dataset["span"]).toBe("2");
    expect(b.dataset["span"]).toBe("3");
    expect(c.dataset["span"]).toBe("2");
    expect([...root.children]).toEqual([a, b, c]);

    yield* grid.measure(836);
    expect(root.dataset["columns"]).toBe("4");
    expect(b.dataset["span"]).toBe("4");
    yield* grid.setProps({ ...props, maxColumns: 5, minColumnWidth: 160, gap: 4 });
    expect(root.dataset["columns"]).toBe("5");
    expect(root.style.getPropertyValue("--dashboard-grid-gap")).toBe("4px");
    expect(b.dataset["span"]).toBe("4");

    yield* grid.measure(80);
    expect(root.dataset["columns"]).toBe("1");
    expect(b.dataset["span"]).toBe("1");

    yield* grid.measure(900);
    expect(b.dataset["span"]).toBe("4");
    expect(grid.events()).toEqual([]);
    expect(grid.observer.observe).toHaveBeenCalledTimes(1);

    yield* grid.close;
    expect(grid.observer.disconnect).toHaveBeenCalledTimes(1);
  }),
);

it.effect("requests one step from the displayed span and waits for the controlled value", () =>
  Effect.gen(function* () {
    const grid = yield* mountGrid();
    const widen = grid.find<HTMLButtonElement>('[aria-label="Widen A"]');
    const narrowA = grid.find<HTMLButtonElement>('[aria-label="Narrow A"]');
    const narrowB = grid.find<HTMLButtonElement>('[aria-label="Narrow B"]');
    const a = grid.find('[aria-label="A"]');
    const status = a.querySelector("[role='status']");

    expect(widen.type).toBe("button");
    expect(widen.getAttribute("aria-describedby")).toBe(status?.id);
    expect(status?.textContent).toBe("1");
    expect(widen.getAttribute("aria-disabled")).toBe("true");
    widen.click();
    yield* settle;
    expect(grid.events()).toEqual([]);

    yield* grid.measure(900);
    widen.focus();
    widen.click();
    yield* settle;
    expect(grid.events()).toEqual([DashboardGridEvents.RequestedSpan({ id: "A", span: 3 })]);
    expect(a.dataset["span"]).toBe("2");
    expect(status?.textContent).toBe("2");

    yield* grid.setProps({
      ...props,
      widgets: props.widgets.map((widget) => (widget.id === "A" ? { ...widget, span: 3 } : widget)),
    });
    expect(a.dataset["span"]).toBe("3");
    expect(status?.textContent).toBe("3");
    expect(widen.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(widen);
    widen.click();
    narrowB.click();
    yield* settle;
    expect(grid.events()).toEqual([
      DashboardGridEvents.RequestedSpan({ id: "A", span: 3 }),
      DashboardGridEvents.RequestedSpan({ id: "B", span: 3 }),
    ]);

    yield* grid.measure(412);
    expect(a.dataset["span"]).toBe("2");
    narrowA.click();
    yield* settle;
    expect(grid.events()?.at(-1)).toEqual(DashboardGridEvents.RequestedSpan({ id: "A", span: 1 }));
    expect(a.dataset["span"]).toBe("2");
  }),
);

it.effect("keeps only the focused resize control's widget status live", () =>
  Effect.gen(function* () {
    const grid = yield* mountGrid();

    const statuses = props.widgets.map(({ id }) =>
      grid.find(`[aria-label="${id}"] [role="status"]`),
    );

    const live = () => statuses.map((status) => status.getAttribute("aria-live"));
    const widenA = grid.find<HTMLButtonElement>('[aria-label="Widen A"]');
    const narrowA = grid.find<HTMLButtonElement>('[aria-label="Narrow A"]');
    const narrowB = grid.find<HTMLButtonElement>('[aria-label="Narrow B"]');

    expect(live()).toEqual(["off", "off", "off"]);
    yield* grid.measure(900);
    expect(live()).toEqual(["off", "off", "off"]);

    widenA.focus();
    yield* settle;
    expect(live()).toEqual(["polite", "off", "off"]);
    yield* grid.setProps({
      ...props,
      widgets: props.widgets.map((widget) => (widget.id === "A" ? { ...widget, span: 3 } : widget)),
    });
    expect(statuses.map((status) => status.textContent)).toEqual(["3", "4", "2"]);
    expect(live()).toEqual(["polite", "off", "off"]);

    narrowA.focus();
    yield* settle;
    widenA.dispatchEvent(new FocusEvent("blur"));
    yield* settle;
    expect(live()).toEqual(["polite", "off", "off"]);

    narrowB.focus();
    yield* settle;
    expect(live()).toEqual(["off", "polite", "off"]);
    yield* grid.measure(80);
    expect(statuses.map((status) => status.textContent)).toEqual(["1", "1", "1"]);
    expect(live()).toEqual(["off", "polite", "off"]);

    narrowB.blur();
    yield* settle;
    expect(live()).toEqual(["off", "off", "off"]);
    yield* grid.measure(900);
    expect(live()).toEqual(["off", "off", "off"]);
  }),
);
