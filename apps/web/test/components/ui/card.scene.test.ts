/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlPlay, HtmlScene } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { Card } from "../../../src/components/ui/card.ts";
import { CardCases, CardExample, cardExamples } from "./card.cases.ts";

const region = (name: string) => HtmlLocator.role("region", { name });

const heading = (name: string, level: number) => HtmlLocator.role("heading", { name, level });

const button = (name: string) => HtmlLocator.role("button", { name });

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

class Tips extends Context.Service<Tips, { readonly tip: string }>()("test/Tips") {}

const closedApi = <M>(
  h: Html.H<M>,
  action: View.Element<M, Hints>,
  child: View.Element<M, Tips>,
) => {
  const children = [child];

  // @ts-expect-error: there is no class option.
  Card(h, { children, class: "wide" });
  // @ts-expect-error: there is no className option.
  Card(h, { children, className: "wide" });
  // @ts-expect-error: there is no style option.
  Card(h, { children, style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Card(h, { children }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Card(h, { children }).style({ inlineSize: "100%" });
  // @ts-expect-error: a card is not clickable.
  Card(h, { children, onPress: undefined });
  // @ts-expect-error: a heading level needs a title.
  Card(h, { children, headingLevel: 3 });
  // @ts-expect-error: a title ref needs a title.
  Card(h, { children, titleRef: Html.ref("MissingTitle", "h2") });
  // @ts-expect-error: an action needs a title.
  Card(h, { children, action });
  // @ts-expect-error: the page's h1 is not a card title.
  Card(h, { title: "Tonight", headingLevel: 1, children });

  const card = Card(h, { title: "Tonight", action, children: [child] });
  const required: View.Element<M, Hints | Tips> = card;
  // @ts-expect-error: the action's service requirement is kept.
  const withoutHints: View.Element<M, Tips> = card;
  // @ts-expect-error: the children's service requirements are kept.
  const withoutTips: View.Element<M, Hints> = card;

  return [required, withoutHints, withoutTips];
};

describe("Card", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a section named by its level 2 heading", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CardExample, cardExamples.titled.props);

      scene
        .expect(region("Tonight"))
        .toHaveAttributes({ "aria-label": "Tonight", "aria-labelledby": false })
        .expect(heading("Tonight", 2))
        .toHaveAttribute("tabindex", false);
    }),
  );

  it.effect("focuses the nested title on request without adding a Tab stop", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(CardCases.focus);
      const title = heading("Tonight", 3);

      yield* play.expect(title).toHaveAttribute("tabindex", "-1");
      yield* play.click(button("Focus title"));
      yield* play.expect(title).toBeFocused();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("takes the heading level its surroundings need", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CardExample, cardExamples.nested.props);

      scene.expect(heading("Tonight", 3)).toExist();
    }),
  );

  it.effect("is not a landmark and has no heading without a title", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CardExample, cardExamples.untitled.props);

      scene
        .expect(HtmlLocator.role("region"))
        .toBeAbsent()
        .expect(HtmlLocator.role("heading"))
        .toBeAbsent()
        .expect(Locator.text("Set the table"))
        .toExist();
    }),
  );

  it.effect("keeps its action working", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(CardExample, cardExamples.action.props);

      scene.click(button("Edit")).expect(HtmlLocator.role("status")).toHaveText("Presses: 1");
    }),
  );
});
