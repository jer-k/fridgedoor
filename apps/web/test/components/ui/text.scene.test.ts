/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Text } from "../../../src/components/ui/text.ts";
import { TextExample, textExamples } from "./text.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Text(h, { children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  Text(h, { children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  Text(h, { children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  Text(h, { children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  Text(h, { children: [] }).style({ inlineSize: "100%" });

  // @ts-expect-error: sizes are names.
  Text(h, { children: [], size: "heading" });

  // @ts-expect-error: tones are meanings, not colors.
  Text(h, { children: [], tone: "red" });
};

describe("Text", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a paragraph unless told otherwise", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TextExample, textExamples.plain.props);

      scene.expect(Locator.tag("p")).toHaveText("Recycling goes out on Tuesday night.");
    }),
  );
});
