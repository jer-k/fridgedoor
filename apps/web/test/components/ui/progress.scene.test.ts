/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Progress } from "../../../src/components/ui/progress.ts";
import { progressExamples, ProgressExample } from "./progress.cases.ts";

const bar = (name: string) => HtmlLocator.role("progressbar", { name });

const filled = (percentage: number) =>
  Locator.attr("style", `translate:calc(max(${percentage}%, var(--fd-ui-spacing) * 2) - 100%) 0`);

const nothing = Locator.attr("style", "translate:-100% 0");

const closedApi = <M>(h: Html.H<M>) => {
  const options = { key: "chores", label: "Chores done", value: 3 };

  // @ts-expect-error: there is no class option.
  Progress(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  Progress(h, { key: "a", label: "A", value: 1, className: "wide" });
  // @ts-expect-error: there is no style option.
  Progress(h, { key: "b", label: "B", value: 1, style: { inlineSize: "100%" } });
  // @ts-expect-error: the value is always known.
  Progress(h, { key: "c", label: "C", value: null });
  // @ts-expect-error: a finished element takes no classes.
  Progress(h, options).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Progress(h, options).style({ inlineSize: "100%" });
};

describe("Progress", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("names the bar and reads the value text", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ProgressExample, progressExamples.partly.props);

      scene
        .expect(bar("Chores done"))
        .toHaveAttributes({
          "aria-valuemin": "0",
          "aria-valuemax": "5",
          "aria-valuenow": "3",
          "aria-valuetext": "3 of 5",
        })
        .expect(filled(60))
        .toExist();
    }),
  );

  it.effect("shows a whole percentage without a value text", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ProgressExample, { label: "Basket", value: 2, max: 3 });

      scene.expect(bar("Basket")).toHaveAttribute("aria-valuetext", "67%");
    }),
  );

  it.effect("keeps a hidden label as the name", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ProgressExample, progressExamples.hidden.props);

      scene
        .expect(bar("Chores done"))
        .toExist()
        .expect(Locator.className("sr-only"))
        .toHaveText("Chores done");
    }),
  );

  it.effect("hides just the number and keeps custom value text accessible", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ProgressExample, {
        ...progressExamples.partly.props,
        valueHidden: true,
      });

      scene
        .expect(bar("Chores done"))
        .toHaveAttribute("aria-valuetext", "3 of 5")
        .expect(Locator.text("3 of 5"))
        .toBeAbsent()
        .expect(Locator.text("Chores done"))
        .toExist();
    }),
  );

  it.effect("keeps the full named bar with both captions hidden", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ProgressExample, progressExamples.reached.props);

      scene
        .expect(bar("Reward goal progress"))
        .toHaveAttributes({ "aria-valuetext": "100%", "aria-valuenow": "5" })
        .expect(Locator.text("100%"))
        .toBeAbsent()
        .expect(filled(100))
        .toExist();
    }),
  );

  it.effect("moves to a new value", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ProgressExample, progressExamples.press.props);

      scene
        .expect(nothing)
        .toExist()
        .click(HtmlLocator.role("button", { name: "Add" }))
        .expect(filled(25))
        .toExist();
    }),
  );

  for (const [given, max, now, fill] of [
    [-4, 5, 0, nothing],
    [9, 5, 5, filled(100)],
    [Number.NaN, 5, 0, nothing],
    [Number.POSITIVE_INFINITY, 5, 5, filled(100)],
    [Number.NEGATIVE_INFINITY, 5, 0, nothing],
    [3, 0, 0, nothing],
    [3, -5, 0, nothing],
    [3, Number.NaN, 0, nothing],
    [3, Number.POSITIVE_INFINITY, 0, nothing],
  ] as const) {
    it.effect(`holds a value of ${given} out of ${max} to the range`, () =>
      Effect.gen(function* () {
        const scene = yield* HtmlScene.make(ProgressExample, {
          label: "Chores",
          value: given,
          max,
        });

        scene
          .expect(bar("Chores"))
          .toHaveAttribute("aria-valuenow", String(now))
          .expect(fill)
          .toExist();
      }),
    );
  }
});
