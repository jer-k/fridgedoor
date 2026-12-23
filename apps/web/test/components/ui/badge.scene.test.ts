/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Badge } from "../../../src/components/ui/badge.ts";
import { badgeExamples, BadgeExample } from "./badge.cases.ts";

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Badge(h, { label: "Done", class: "wide" });
  // @ts-expect-error: there is no className option.
  Badge(h, { label: "Done", className: "wide" });
  // @ts-expect-error: there is no style option.
  Badge(h, { label: "Done", style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no press.
  Badge(h, { label: "Done", onPress: undefined });
  // @ts-expect-error: a finished element takes no classes.
  Badge(h, { label: "Done" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Badge(h, { label: "Done" }).style({ inlineSize: "100%" });
};

const badge = Locator.tag("span");

const text = Locator.tag("bdi");

describe("Badge", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is neutral text with no icon by default", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(BadgeExample, badgeExamples.neutral.props);

      scene
        .expect(text)
        .toHaveText("Weekly")
        .expect(badge)
        .toHaveAttribute("class", /bg-fill text-ink/)
        .expect(Locator.tag("svg"))
        .toBeAbsent();
    }),
  );

  it.effect("hides its icon from assistive technology", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(BadgeExample, badgeExamples.warning.props);

      scene
        .expect(Locator.tag("svg"))
        .toHaveAttribute("aria-hidden", "true")
        .expect(text)
        .toHaveText("Late");
    }),
  );

  it.effect("keeps a short label whole beside its neighbors", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(BadgeExample, badgeExamples.count.props);

      scene.expect(Locator.className("shrink-0")).toExist();
    }),
  );

  it.effect("lets a long unbroken label break anywhere", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(BadgeExample, badgeExamples.unbroken.props);

      scene
        .expect(text)
        .toHaveAttribute("class", /wrap-anywhere/)
        .expect(Locator.className("shrink-0"))
        .toBeAbsent();
    }),
  );
});
