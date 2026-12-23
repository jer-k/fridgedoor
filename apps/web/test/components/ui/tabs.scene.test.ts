/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Tabs as KitTabs, TabsEvents } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { RevealTab, Tabs } from "../../../src/components/ui/tabs.ts";
import { tabsExamples, TabsExample } from "./tabs.cases.ts";

const tab = (name: string) => HtmlLocator.role("tab", { name });

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, message: M, hinted: View.Element<M, Hints>) => {
  const tabs = [
    { value: "board", label: "Board" },
    { value: "routine", label: "My routine" },
  ] as const;

  const base = {
    key: "tasks",
    label: "Tasks",
    value: "board",
    onSelect: () => message,
    tabs,
    panel: () => [],
  } as const;

  // @ts-expect-error: there is no class option.
  Tabs(h, { ...base, class: "wide" });
  // @ts-expect-error: there is no className option.
  Tabs(h, { ...base, className: "wide" });
  // @ts-expect-error: there is no style option.
  Tabs(h, { ...base, style: { inlineSize: "100%" } });
  // @ts-expect-error: the value must be one of the tabs.
  Tabs(h, { ...base, value: "streaks" });

  Tabs(h, {
    key: "tasks",
    label: "Tasks",
    value: "routine",
    tabs: [
      { value: "board", label: "Board" },
      { value: "routine", label: "My routine" },
    ],
    onSelect: (value) => {
      const known: "board" | "routine" = value;

      return known === value ? message : message;
    },
    panel: (value) => {
      // @ts-expect-error: the panel's value is the tabs' union, not wider.
      const other: "board" = value;

      return other;
    },
  });

  const beside = Tabs(h, { ...base, action: hinted });
  const needed: View.Child<M, Hints> = beside;
  // @ts-expect-error: the action's service requirement is kept.
  const unneeded: View.Child<M> = beside;

  const kept = Tabs(h, { ...base, panel: () => [hinted] });
  const required: View.Child<M, Hints> = kept;
  // @ts-expect-error: the panel's service requirement is kept.
  const free: View.Child<M> = kept;

  return [needed, unneeded, required, free];
};

describe("Tabs", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("names the list, and selects a section", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TabsExample, tabsExamples.three.props);

      scene
        .expectMount(RevealTab({}))
        .expect(HtmlLocator.role("tablist", { name: "Tasks" }))
        .toExist()
        .expect(tab("Board"))
        .toHaveAttribute("aria-selected", "true")
        .expect(HtmlLocator.role("tabpanel"))
        .toHaveText("Board for this household")
        .childEmit(
          KitTabs,
          "example",
          TabsEvents.Selected({ value: "routine", activationDirection: "right" }),
        )
        .expectMount(RevealTab({}))
        .expect(tab("My routine"))
        .toHaveAttribute("aria-selected", "true")
        .expect(HtmlLocator.role("tabpanel"))
        .toHaveText("My routine for this household");
    }),
  );

  it.effect("draws one control beside the list, not inside it", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TabsExample, tabsExamples.action.props);

      scene
        .expectMount(RevealTab({}))
        .expect(HtmlLocator.role("radiogroup", { name: "View" }))
        .toExist()
        .expect(Locator.inside(Locator.attr("role", "tablist"), Locator.tag("button")))
        .toHaveCount(3);
    }),
  );

  it.effect("points every tab at a panel and fills only the selected one", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TabsExample, tabsExamples.three.props);

      scene
        .expectMount(RevealTab({}))
        .expect(Locator.attr("aria-controls", /panel/))
        .toHaveCount(3)
        .expect(Locator.attr("role", "tabpanel"))
        .toHaveCount(3)
        .expect(Locator.tag("p"))
        .toHaveCount(1);
    }),
  );

  it.effect("marks a disabled tab and leaves it focusable", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(TabsExample, tabsExamples.disabled.props);

      scene
        .expectMount(RevealTab({}))
        .expect(tab("Streaks"))
        .toHaveAttributes({ "aria-disabled": "true", disabled: false });
    }),
  );
});
