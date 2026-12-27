/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Heading } from "../../../src/components/ui/heading.ts";
import { HeadingExample, headingExamples } from "./heading.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Heading(h, { level: 2, children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  Heading(h, { level: 2, children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  Heading(h, { level: 2, children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  Heading(h, { level: 2, children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  Heading(h, { level: 2, children: [] }).style({ inlineSize: "100%" });

  // @ts-expect-error: the h1 belongs to PageHeader.
  Heading(h, { level: 1, children: [] });

  // @ts-expect-error: a level is required.
  Heading(h, { children: [] });
};

const groceries = HtmlLocator.role("heading", { name: "Groceries", level: 3 });

describe("Heading", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("takes its level, and no focus without an id", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(HeadingExample, headingExamples.deepest.props);
      const frozen = HtmlLocator.role("heading", { name: "Frozen", level: 6 });

      scene.expect(frozen).toExist().expect(Locator.attr("tabindex")).toHaveCount(0);
    }),
  );

  it.effect("can be focused when it has an id", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(HeadingExample, headingExamples.focusable.props);

      scene
        .expect(groceries)
        .toHaveAttribute("id", "heading-example")
        .expect(groceries)
        .toHaveAttribute("tabindex", "-1");
    }),
  );
});
