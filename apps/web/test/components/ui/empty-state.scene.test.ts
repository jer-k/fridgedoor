/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { EmptyState } from "../../../src/components/ui/empty-state.ts";
import { EmptyStateExample, emptyStateExamples } from "./empty-state.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, action: View.Element<M, Hints>) => {
  // @ts-expect-error: there is no class option.
  EmptyState(h, { title: "No chores", class: "wide" });
  // @ts-expect-error: there is no className option.
  EmptyState(h, { title: "No chores", className: "wide" });
  // @ts-expect-error: there is no style option.
  EmptyState(h, { title: "No chores", style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  EmptyState(h, { title: "No chores" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  EmptyState(h, { title: "No chores" }).style({ inlineSize: "100%" });

  const hinted = EmptyState(h, { title: "No chores", action });
  const required: View.Element<M, Hints> = hinted;
  // @ts-expect-error: the action's service requirement is kept.
  const free: View.Element<M> = hinted;

  return [required, free];
};

describe("EmptyState", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws only a title, with no heading or live region", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(EmptyStateExample, emptyStateExamples.titleOnly.props);

      scene
        .expect(Locator.text("No reminders due"))
        .toExist()
        .expect(Locator.tag("p"))
        .toHaveCount(1)
        .expect(Locator.tag("svg"))
        .toHaveCount(0)
        .expect(HtmlLocator.role("button"))
        .toHaveCount(0)
        .expect(HtmlLocator.role("heading"))
        .toHaveCount(0)
        .expect(Locator.attr("aria-live"))
        .toHaveCount(0);
    }),
  );

  it.effect("hides its icon and keeps its action working", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(EmptyStateExample, emptyStateExamples.everything.props);

      scene
        .expect(Locator.tag("svg"))
        .toHaveAttribute("aria-hidden", "true")
        .expect(Locator.text("Chores you add for the evening show up here."))
        .toExist()
        .click(HtmlLocator.role("button", { name: "Add chore" }))
        .expect(HtmlLocator.role("status"))
        .toHaveText("Presses: 1");
    }),
  );
});
