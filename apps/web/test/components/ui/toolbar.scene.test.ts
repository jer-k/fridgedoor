/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { ButtonElement } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Toolbar } from "../../../src/components/ui/toolbar.ts";
import { ToolbarExample, toolbarExamples } from "./toolbar.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const group = (name: string) => HtmlLocator.role("group", { name });

const status = HtmlLocator.role("status");

const wrappers = Locator.attr("class", /items-center gap-related$/);

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

class Titles extends Context.Service<Titles, { readonly title: string }>()("test/Titles") {}

const closedApi = <M>(
  h: Html.H<M>,
  withHints: (element: ButtonElement<M>) => ButtonElement<M, Hints>,
  withTitles: (element: ButtonElement<M>) => ButtonElement<M, Titles>,
) => {
  const start = [Button(h, { label: "Today" })];
  // @ts-expect-error: there is no class option.
  Toolbar(h, { label: "Week", start, class: "wide" });
  // @ts-expect-error: there is no className option.
  Toolbar(h, { label: "Week", start, className: "wide" });
  // @ts-expect-error: there is no style option.
  Toolbar(h, { label: "Week", start, style: { marginBlock: "1rem" } });
  // @ts-expect-error: a finished element takes no classes.
  Toolbar(h, { label: "Week", start }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Toolbar(h, { label: "Week", start }).style({ marginBlock: "1rem" });
  // @ts-expect-error: entries are elements, not text.
  Toolbar(h, { label: "Week", start: ["Today"] });

  const hinted = Toolbar(h, {
    label: "Week",
    start: [false, Button(h, { label: "Previous", part: withHints })],
    end: [null, Button(h, { label: "Next", part: withTitles })],
  });

  const required: View.Element<M, Hints | Titles> = hinted;
  // @ts-expect-error: the end controls' service requirements are kept.
  const hintsOnly: View.Element<M, Hints> = hinted;
  // @ts-expect-error: the start controls' service requirements are kept.
  const titlesOnly: View.Element<M, Titles> = hinted;
  const free: View.Element<M> = Toolbar(h, { label: "Week", start });

  return [required, hintsOnly, titlesOnly, free];
};

describe("Toolbar", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a named group whose controls keep their own tab stops", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ToolbarExample, toolbarExamples.startAndEnd.props);

      scene
        .expect(group("Calendar view"))
        .toExist()
        .expect(HtmlLocator.role("toolbar"))
        .toBeAbsent()
        .expect(button("Today"))
        .toHaveAttribute("tabindex", false)
        .expect(button("Add event"))
        .toHaveAttribute("tabindex", false)
        .click(button("Today"))
        .expect(status)
        .toHaveText("Pressed: Today. View: Week.");
    }),
  );

  it.effect("leaves out conditional entries", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ToolbarExample, toolbarExamples.withoutAdd.props);

      scene.expect(button("Add event")).toBeAbsent();
    }),
  );

  it.effect("draws no wrapper for an empty group", () =>
    Effect.gen(function* () {
      const startOnly = yield* HtmlScene.make(ToolbarExample, toolbarExamples.startOnly.props);
      const endOnly = yield* HtmlScene.make(ToolbarExample, toolbarExamples.endOnly.props);

      startOnly
        .expect(wrappers)
        .toHaveCount(1)
        .expect(group("Calendar view"))
        .toHaveAttribute("class", /justify-between/);

      endOnly
        .expect(wrappers)
        .toHaveCount(1)
        .expect(group("Meals"))
        .toHaveAttribute("class", /justify-end/);
    }),
  );
});
