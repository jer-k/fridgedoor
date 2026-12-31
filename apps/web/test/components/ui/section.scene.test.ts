/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Section } from "../../../src/components/ui/section.ts";
import { sectionExamples, SectionExample } from "./section.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

class Names extends Context.Service<Names, { readonly name: string }>()("test/Names") {}

const closedApi = <M>(
  h: Html.H<M>,
  hinted: View.Element<M, Hints>,
  named: View.Element<M, Names>,
) => {
  // @ts-expect-error: there is no class option.
  Section(h, { title: "Recipes", children: [], class: "wide" });
  // @ts-expect-error: there is no className option.
  Section(h, { title: "Recipes", children: [], className: "wide" });
  // @ts-expect-error: there is no style option.
  Section(h, { title: "Recipes", children: [], style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Section(h, { title: "Recipes", children: [] }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Section(h, { title: "Recipes", children: [] }).style({ inlineSize: "100%" });
  // @ts-expect-error: a section's heading is never the page's.
  Section(h, { title: "Recipes", children: [], headingLevel: 1 });

  const plain: View.Element<M> = Section(h, { title: "Recipes", children: ["None yet"] });
  const both = Section(h, { title: "Recipes", action: hinted, children: [named, "More"] });
  const required: View.Element<M, Hints | Names> = both;
  // @ts-expect-error: the action's service requirement is kept.
  const withoutAction: View.Element<M, Names> = both;
  // @ts-expect-error: the children's service requirements are kept.
  const withoutChildren: View.Element<M, Hints> = both;

  return [plain, required, withoutAction, withoutChildren];
};

const landmark = HtmlLocator.role("region", { name: "Recipes" });

describe("Section", () => {
  it("keeps its API closed to callers and keeps requirements", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a landmark named by its level 2 heading, with no empty detail", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SectionExample, sectionExamples.title.props);

      scene
        .expect(landmark)
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "Recipes", level: 2 }))
        .toExist()
        .expect(Locator.tag("p"))
        .toHaveCount(0)
        .expect(HtmlLocator.role("button"))
        .toHaveCount(0);
    }),
  );

  it.effect("takes another heading level", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SectionExample, {
        ...sectionExamples.title.props,
        headingLevel: 4,
      });

      scene.expect(HtmlLocator.role("heading", { name: "Recipes", level: 4 })).toExist();
    }),
  );

  it.effect("keeps the count out of the heading and toggles the completed chores", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SectionExample, sectionExamples.chores.props);
      const action = HtmlLocator.role("button", { name: "Completed chores" });
      const list = Locator.tag("ul");

      scene
        .expect(HtmlLocator.role("heading", { level: 2, name: "Chores" }))
        .toExist()
        .expect(Locator.tag("p"))
        .toHaveText("0 chores remaining")
        .expect(action)
        .toHaveAttributes({ "aria-expanded": "false", "aria-controls": false })
        .click(action);

      const id = list.all(scene.root)[0]?.attrs?.["id"];

      if (!id) throw new Error("The completed chores list needs an ID");

      scene
        .expect(action)
        .toHaveAttributes({ "aria-expanded": "true", "aria-controls": id })
        .expect(HtmlLocator.role("listitem"))
        .toHaveText("Water the herbs")
        .click(action)
        .expect(list)
        .toBeAbsent();
    }),
  );

  it.effect("shows its detail and runs its action", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SectionExample, sectionExamples.both.props);

      scene
        .expect(Locator.tag("p"))
        .toHaveText("24 saved")
        .click(HtmlLocator.role("button", { name: "Add recipe" }))
        .expect(HtmlLocator.role("status"))
        .toHaveText("Presses: 1");
    }),
  );
});
