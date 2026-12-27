/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Row } from "../../../src/components/ui/row.ts";
import { RowExample, rowExamples } from "./row.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Row(h, { children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  Row(h, { children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  Row(h, { children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  Row(h, { children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  Row(h, { children: [] }).style({ inlineSize: "100%" });

  // @ts-expect-error: rows always wrap.
  Row(h, { children: [], wrap: false });

  // @ts-expect-error: only the first or last child can grow.
  Row(h, { children: [], grow: 2 });
};

describe("Row", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws its children in reading order and keeps their presses", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(RowExample, rowExamples.first.props);

      scene
        .click(HtmlLocator.role("button", { name: "Edit" }))
        .expect(HtmlLocator.role("status"))
        .toHaveText("Presses: 1");
    }),
  );
});
