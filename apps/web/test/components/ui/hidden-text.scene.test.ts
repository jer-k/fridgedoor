/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { HiddenText } from "../../../src/components/ui/hidden-text.ts";
import { HiddenTextExample, hiddenTextExamples } from "./hidden-text.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  HiddenText(h, { children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  HiddenText(h, { children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  HiddenText(h, { children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  HiddenText(h, { children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  HiddenText(h, { children: [] }).style({ inlineSize: "100%" });
};

const status = HtmlLocator.role("status");

describe("HiddenText", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is in the page, empty, before there is something to say", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(HiddenTextExample, hiddenTextExamples.status.props);

      scene
        .expect(status)
        .toHaveText("")
        .click(HtmlLocator.role("button", { name: "Add milk" }))
        .expect(status)
        .toHaveText("Added milk. 1 on the list.");
    }),
  );
});
