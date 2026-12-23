/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Page } from "../../../src/components/ui/page.ts";
import { pageExamples, PageExample } from "./page.cases.ts";

const heading = (name: string) => HtmlLocator.role("heading", { name });

class Meals extends Context.Service<Meals, { readonly week: string }>()("test/Meals") {}

class Clock extends Context.Service<Clock, { readonly now: string }>()("test/Clock") {}

const closedApi = <M>(
  h: Html.H<M>,
  header: View.Element<M, Clock>,
  meals: View.Element<M, Meals>,
  shown: boolean,
) => {
  const header_ = h.header;

  // @ts-expect-error: there is no class option.
  Page(h, { header: header_, children: [], class: "wide" });
  // @ts-expect-error: there is no className option.
  Page(h, { header: header_, children: [], className: "wide" });
  // @ts-expect-error: there is no style option.
  Page(h, { header: header_, children: [], style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Page(h, { header: header_, children: [] }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Page(h, { header: header_, children: [] }).style({ inlineSize: "100%" });
  // @ts-expect-error: the header is required.
  Page(h, { children: [] });

  const page = Page(h, { header, children: [shown && meals, null, undefined] });
  const required: View.Element<M, Clock | Meals> = page;
  // @ts-expect-error: the header's service requirement is kept.
  const noHeader: View.Element<M, Meals> = page;
  // @ts-expect-error: a child's service requirement is kept.
  const noChild: View.Element<M, Clock> = page;
  const free: View.Element<M> = Page(h, { header: header_, children: [h.p("Tacos")] });

  return [required, noHeader, noChild, free];
};

describe("Page", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws the header and each section, with no landmark of its own", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageExample, pageExamples.full.props);

      scene
        .expect(heading("Meals"))
        .toExist()
        .expect(heading("Tonight"))
        .toExist()
        .expect(heading("This week"))
        .toExist()
        .expect(HtmlLocator.role("main"))
        .toBeAbsent()
        .expect(Locator.className("max-w-168"))
        .toHaveCount(0);
    }),
  );

  it.effect("limits a reading page's width", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageExample, pageExamples.reading.props);

      scene.expect(Locator.className("max-w-168")).toHaveCount(1);
    }),
  );

  it.effect("draws nothing for a child that is left out", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageExample, pageExamples.leftOut.props);

      scene
        .expect(heading("Tonight"))
        .toBeAbsent()
        .expect(heading("This week"))
        .toExist()
        .expect(Locator.tag("section"))
        .toHaveCount(1);
    }),
  );
});
