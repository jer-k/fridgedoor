import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { TrackMenuRoot } from "../../src/components/ui/menu.ts";
import { RevealTab } from "../../src/components/ui/tabs.ts";
import { SharedListPanel, SharedListPanelEvent } from "../../src/lists/shared-list-panel.ts";
import { ListsPageNoDeps } from "../../src/pages/lists.ts";
import { ListsReadFailed } from "../../src/queries/lists.ts";
import { AppRoute } from "../../src/routes.ts";

it.effect(
  "keeps the initial list active after a remote insert and lets an explicit link take priority",
  () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ListsPageNoDeps, { route: AppRoute.Lists() });
      const groceries = { id: "z-groceries", name: "Groceries", version: "1" };
      const errands = { id: "a-errands", name: "Errands", version: "1" };
      const groceriesTab = HtmlLocator.role("tab", { name: "Groceries" });
      const errandsTab = HtmlLocator.role("tab", { name: "Errands" });

      scene.loaded("lists", []).expectMount(TrackMenuRoot());
      scene.loaded("lists", [groceries]).expectMount(RevealTab({}));
      scene.expect(groceriesTab).toHaveAttribute("aria-selected", "true");

      scene.loaded("lists", [errands, groceries]);
      scene.expect(groceriesTab).toHaveAttribute("aria-selected", "true");

      scene
        .props({ route: AppRoute.Lists({ search: { list: errands.id } }) })
        .expectMount(RevealTab({}));
      scene.expect(errandsTab).toHaveAttribute("aria-selected", "true");
      scene.keepPending("openList");
    }),
);

const list = (id: string, name: string) => ({ id, name, version: "1" });

const read = (id: string, name: string) => ({ ...list(id, name), items: [] });

const errands = list("a", "Errands");

const zoo = list("c", "Zoo");

const missing = new ListsReadFailed({ missing: true });

/** The tabs from first to last, the selected one marked. */
const tabRow = (nodes: ReadonlyArray<Locator.Node>) =>
  nodes.map((node) => Locator.textOf(node) + (node.attrs?.["aria-selected"] === "true" ? "*" : ""));

it.effect("keeps one tab for the open list, in id order, until someone picks another", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ListsPageNoDeps, {
      route: AppRoute.Lists({ search: { list: "b" } }),
    });

    const row = () => tabRow(scene.current.all(HtmlLocator.role("tab")));

    scene.loaded("openList", read("b", "Groceries")).expectMount(RevealTab({}));
    expect(row()).toEqual(["Groceries*"]);

    scene.loaded("lists", [errands, zoo]);
    expect(row()).toEqual(["Errands", "Groceries*", "Zoo"]);

    scene.loaded("lists", [errands, list("b", "Groceries"), zoo]);
    expect(row()).toEqual(["Errands", "Groceries*", "Zoo"]);

    scene.loaded("openList", read("b", "Food"));
    expect(row()).toEqual(["Errands", "Food*", "Zoo"]);

    scene.loaded("lists", [errands, zoo]);
    scene.loadFailed("openList", missing);
    expect(row()).toEqual(["Errands", "Food*", "Zoo"]);

    scene
      .props({ route: AppRoute.Lists({ search: { list: "c" } }) })
      .loaded("openList", read("c", "Zoo"))
      .expectMount(RevealTab({}));
    expect(row()).toEqual(["Errands", "Zoo*"]);
  }),
);

it.effect("drops the tab of the last deleted list unless its panel holds a draft", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ListsPageNoDeps, { route: AppRoute.Lists() });
    const row = () => tabRow(scene.current.all(HtmlLocator.role("tab")));

    scene.loaded("lists", [zoo]).loaded("openList", read("c", "Zoo")).expectMount(RevealTab({}));
    scene.loaded("lists", []);
    expect(row()).toEqual(["Zoo*"]);

    scene.childEmit(
      SharedListPanel,
      "panel",
      SharedListPanelEvent.ChangedHolding({ holding: true }),
    );
    scene.loadFailed("openList", missing);
    expect(row()).toEqual(["Zoo*"]);

    scene.childEmit(
      SharedListPanel,
      "panel",
      SharedListPanelEvent.ChangedHolding({ holding: false }),
    );
    expect(row()).toEqual([]);
  }),
);

it.effect("selects no tab for a list whose name never loaded", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ListsPageNoDeps, {
      route: AppRoute.Lists({ search: { list: "gone" } }),
    });

    scene.loadFailed("openList", missing).loaded("lists", [errands, zoo]);
    expect(tabRow(scene.current.all(HtmlLocator.role("tab")))).toEqual(["Errands", "Zoo"]);
  }),
);

it.effect("discards an uncertain creation and releases idle protection without another write", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ListsPageNoDeps, { route: AppRoute.Lists() });
    const blocker = Locator.attr("data-prevent-idle", "");
    const discard = HtmlLocator.role("button", { name: "Discard draft" });

    scene.given(
      (model) => ({
        ...model,
        draft: {
          name: "Camping",
          retryId: "camping",
          busy: false,
          error: "The list may already exist.",
        },
      }),
      { lists: [] },
    );
    scene.expectMount(TrackMenuRoot());
    scene.expect(blocker).toExist();
    scene.expect(discard).toHaveAttribute("aria-describedby", "lists-create-error");
    scene.click(discard).resolve(HtmlCommand.Focus, { found: true }).expectNone();
    scene.expect(blocker).toBeAbsent();
    scene.expect(HtmlLocator.role("button", { name: "New list" })).toExist();
  }),
);

it.effect("marks a blank list name as invalid", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ListsPageNoDeps, { route: AppRoute.Lists() });
    const name = HtmlLocator.role("textbox", { name: "List name" });

    scene.given((model) => model, { lists: [] }).expectMount(TrackMenuRoot());
    scene.click(HtmlLocator.role("button", { name: "New list" }));
    scene.resolve(HtmlCommand.Focus, { found: true });
    scene.submit(name);
    scene.resolve(HtmlCommand.Focus, { found: true }).expectNone();
    scene.expect(name).toHaveAttribute("aria-invalid", "true");
  }),
);
