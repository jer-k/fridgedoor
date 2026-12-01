// @vitest-environment happy-dom
import { UiSchema } from "@effect/ui";
import { BrowserHost, Html } from "@effect/ui/html";
import { HtmlLocator, HtmlPlay } from "@effect/ui/html/testing";
import { Locator, TestHost } from "@effect/ui/testing";
import { assert, expect, it } from "@effect/vitest";
import { Effect, Predicate, Schema } from "effect";
import { vi } from "vitest";
import { Window } from "happy-dom";
import { busyMonth, MiniMonthCases, MiniMonthMarkup } from "./mini-month.cases.ts";
import { MonthPagerCases } from "./month-pager.cases.ts";
import { emptyMonth, MonthCases, MonthMarkup } from "./month.cases.ts";
import { MiniMonth } from "../../src/ui/mini-month.ts";
import { MonthGrid } from "../../src/ui/month.ts";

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

const PagingMessage = UiSchema.TaggedEnum({
  RequestedMonth: { month: Schema.String },
  ClickedDecember: {},
});

const isMonthRequest = Predicate.isTagged("RequestedMonth");

const DeferredPaging = Html.component({
  name: "DeferredPaging",
  props: Schema.Struct({ view: Schema.Literals(["MonthGrid", "MiniMonth"]) }),
  model: Schema.Struct({ month: Schema.String, requested: Schema.String }),
  message: PagingMessage,
}).make({
  init: () => ({ month: "2026-11", requested: "" }),
  update: {
    RequestedMonth: ($, { month }) => $.evolve({ requested: month }),
    ClickedDecember: ($) => $.evolve({ month: "2026-12" }),
  },
  view: (h, { month, requested }) =>
    h.main(
      h.props.view === "MonthGrid"
        ? MonthGrid(h, {
            props: { ...emptyMonth, month },
            onEmit: (event) =>
              isMonthRequest(event) ? PagingMessage.RequestedMonth(event) : undefined,
            view: (grid) => MonthMarkup(h, grid),
          })
        : MiniMonth(h, {
            props: { ...busyMonth, month },
            onEmit: (event) =>
              isMonthRequest(event) ? PagingMessage.RequestedMonth(event) : undefined,
            view: (navigator) => MiniMonthMarkup(h, navigator),
          }),
      h.button.on("click", PagingMessage.ClickedDecember()).children("Show December"),
      h.output.children(requested),
    ),
});

for (const view of ["MonthGrid", "MiniMonth"] as const) {
  it.effect(`${view} leaves focus on an external control after deferred paging`, () =>
    Effect.gen(function* () {
      const { container, window } = yield* mountPoint;
      yield* BrowserHost.mountEffect(DeferredPaging, { view }, container, { head: false });
      const date = container.querySelector('[aria-label="Sunday, November 15, 2026"]');
      const outside = container.querySelector("main > button");
      assert.instanceOf(date, window.HTMLButtonElement);
      assert.instanceOf(outside, window.HTMLButtonElement);

      date.focus();
      date.dispatchEvent(new window.KeyboardEvent("keydown", { key: "PageDown", bubbles: true }));
      yield* Effect.promise(() =>
        expect.poll(() => container.querySelector("output")?.textContent).toBe("2026-12"),
      );
      expect(container.querySelector('[aria-label="Sunday, November 15, 2026"]')).toBe(date);

      outside.focus();
      outside.click();

      yield* Effect.promise(() =>
        expect
          .poll(() => container.querySelector('[aria-label="Tuesday, December 15, 2026"]'))
          .not.toBeNull(),
      );
      yield* Effect.promise(() => new Promise<void>((resolve) => setImmediate(resolve)));
      expect(window.document.activeElement?.textContent).toBe("Show December");
    }),
  );
}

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
