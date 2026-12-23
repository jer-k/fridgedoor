/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Separator } from "../../../src/components/ui/separator.ts";
import { separatorExamples, SeparatorExample } from "./separator.cases.ts";

const separator = HtmlLocator.role("separator");

const closedApi = <M>(h: Html.H<M>, orientation: "horizontal" | "vertical") => {
  // @ts-expect-error: there is no class option.
  Separator(h, { class: "wide" });
  // @ts-expect-error: there is no className option.
  Separator(h, { className: "wide" });
  // @ts-expect-error: there is no style option.
  Separator(h, { style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no decorative option.
  Separator(h, { decorative: true });
  // @ts-expect-error: a finished element takes no classes.
  Separator(h).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Separator(h).style({ inlineSize: "100%" });
  // @ts-expect-error: a vertical line has no label.
  Separator(h, { orientation: "vertical", label: "or" });
  // @ts-expect-error: a line that may be vertical has no label.
  Separator(h, { orientation, label: "or" });
};

describe("Separator", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a horizontal separator by default", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SeparatorExample, separatorExamples.paragraphs.props);

      scene.expect(separator).toHaveAttributes({ "data-orientation": "horizontal" });
    }),
  );

  it.effect("tells assistive technology when it is vertical", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SeparatorExample, separatorExamples.texts.props);

      scene
        .expect(separator)
        .toHaveAttributes({ "aria-orientation": "vertical", "data-orientation": "vertical" });
    }),
  );

  it.effect("keeps a label readable instead of hiding it in a separator role", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SeparatorExample, separatorExamples.labelled.props);

      scene.expect(separator).toBeAbsent().expect(Locator.text("or")).toExist();
    }),
  );
});
