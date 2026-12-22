/* oxlint-disable anti-slop/no-shape-in-symbol-names, fridgedoor/no-library-restyle -- `shape` is Skeleton's public option name, and these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Skeleton } from "../../../src/components/ui/skeleton.ts";
import { skeletonExamples, SkeletonExample } from "./skeleton.cases.ts";

const status = HtmlLocator.role("status");

const standIns = Locator.attr("aria-hidden", "true");

const pills = Locator.className("rounded-pill");

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Skeleton(h, { label: "Loading", shape: "text", class: "wide" });
  // @ts-expect-error: there is no className option.
  Skeleton(h, { label: "Loading", shape: "text", className: "wide" });
  // @ts-expect-error: there is no style option.
  Skeleton(h, { label: "Loading", shape: "text", style: { inlineSize: "1rem" } });
  // @ts-expect-error: a block is one box, so it takes no count.
  Skeleton(h, { label: "Loading", shape: "block", count: 2 });
  // @ts-expect-error: a label is required.
  Skeleton(h, { shape: "text" });
  // @ts-expect-error: a finished element takes no classes.
  Skeleton(h, { label: "Loading", shape: "text" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Skeleton(h, { label: "Loading", shape: "text" }).style({ inlineSize: "1rem" });
};

describe("Skeleton", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("says only its label and hides the shapes from screen readers", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SkeletonExample, skeletonExamples.rows.props);

      scene.expect(status).toHaveText("Loading chores").expect(standIns).toExist();
    }),
  );

  it.effect("draws three rows of a mark and two lines unless told otherwise", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SkeletonExample, skeletonExamples.rows.props);

      scene.expect(pills).toHaveCount(9);
    }),
  );

  it.effect("draws the asked number of lines", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SkeletonExample, skeletonExamples.oneLine.props);

      scene.expect(pills).toHaveCount(1).expect(Locator.className("w-3/5")).toExist();
    }),
  );

  it.effect("draws one box for a block", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SkeletonExample, skeletonExamples.block.props);

      scene.expect(Locator.className("rounded-card")).toHaveCount(1).expect(pills).toHaveCount(0);
    }),
  );
});
