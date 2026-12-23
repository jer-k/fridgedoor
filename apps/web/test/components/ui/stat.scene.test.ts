/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Stat } from "../../../src/components/ui/stat.ts";
import { statExamples, StatExample } from "./stat.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Stat(h, { label: "Stars", value: "12", class: "wide" });
  // @ts-expect-error: there is no className option.
  Stat(h, { label: "Stars", value: "12", className: "wide" });
  // @ts-expect-error: there is no style option.
  Stat(h, { label: "Stars", value: "12", style: { inlineSize: "100%" } });
  // @ts-expect-error: the caller formats the value.
  Stat(h, { label: "Stars", value: 12 });
  // @ts-expect-error: a finished element takes no classes.
  Stat(h, { label: "Stars", value: "12" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Stat(h, { label: "Stars", value: "12" }).style({ inlineSize: "100%" });
};

describe("Stat", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("pairs the label with its value and then its detail", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StatExample, statExamples.detail.props);

      scene
        .expect(Locator.tag("dl"))
        .toHaveText("Stars128 to go for movie night")
        .expect(Locator.tag("dt"))
        .toHaveText("Stars")
        .expect(Locator.tag("dd"))
        .toHaveCount(2);
    }),
  );

  it.effect("draws no detail or live region unless asked", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StatExample, statExamples.plain.props);

      scene
        .expect(Locator.tag("dd"))
        .toHaveCount(1)
        .expect(Locator.tag("dl"))
        .toHaveAttributes({ role: false, "aria-live": false });
    }),
  );

  it.effect("gives each stat in a row its own list", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StatExample, statExamples.row.props);

      scene.expect(Locator.tag("dl")).toHaveCount(3);
    }),
  );
});
