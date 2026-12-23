/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { PageHeader } from "../../../src/components/ui/page-header.ts";
import { pageHeaderExamples, PageHeaderExample, PageHeaderShowcase } from "./page-header.cases.ts";

const heading = (name: string) => HtmlLocator.role("heading", { name, level: 1 });

const button = (name: string) => HtmlLocator.role("button", { name });

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

class Sync extends Context.Service<Sync, { readonly hint: string }>()("test/Sync") {}

const closedApi = <M>(
  h: Html.H<M>,
  hinted: View.Element<M, Hints>,
  synced: View.Element<M, Sync>,
) => {
  // @ts-expect-error: there is no class option.
  PageHeader(h, { title: "Meals", class: "wide" });
  // @ts-expect-error: there is no className option.
  PageHeader(h, { title: "Meals", className: "wide" });
  // @ts-expect-error: there is no style option.
  PageHeader(h, { title: "Meals", style: { margin: "0" } });
  // @ts-expect-error: the heading level is fixed.
  PageHeader(h, { title: "Meals", level: 2 });
  // @ts-expect-error: the subtitle is plain text.
  PageHeader(h, { title: "Meals", subtitle: hinted });
  // @ts-expect-error: a finished element takes no classes.
  PageHeader(h, { title: "Meals" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  PageHeader(h, { title: "Meals" }).style({ margin: "0" });

  const plain: View.Element<M> = PageHeader(h, { title: "Meals" });
  const both = PageHeader(h, { title: "Meals", actions: [hinted, false, synced] });
  const required: View.Element<M, Hints | Sync> = both;
  // @ts-expect-error: every action's service requirement is kept.
  const partial: View.Element<M, Hints> = both;

  return [plain, required, partial];
};

describe("PageHeader", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws one h1, its subtitle and actions that send messages", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageHeaderExample, pageHeaderExamples.twoActions.props);

      scene
        .expect(heading("Meals"))
        .toHaveAttributes({ id: false, tabindex: false })
        .expect(Locator.tag("header"))
        .toHaveCount(1)
        .expect(Locator.tag("p"))
        .toHaveText("Dec 21 – 27")
        .click(button("Templates"))
        .expect(HtmlLocator.role("status"))
        .toHaveText("Last pressed: Templates");
    }),
  );

  it.effect("is focusable by script only with an id", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageHeaderExample, pageHeaderExamples.focusable.props);

      scene.expect(heading("Meals")).toHaveAttributes({ id: "page-title", tabindex: "-1" });
    }),
  );

  it.effect("draws no subtitle or action row when there is nothing to put in it", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageHeaderExample, pageHeaderExamples.titleOnly.props);

      scene
        .expect(Locator.tag("p"))
        .toHaveCount(0)
        .expect(Locator.className("gap-2"))
        .toHaveCount(0);
    }),
  );

  it.effect("draws every showcase example", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PageHeaderShowcase, {});

      scene.expect(Locator.tag("header")).toHaveCount(8).expect(heading("Settings")).toExist();
    }),
  );
});
