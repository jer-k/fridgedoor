import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { RevealTab } from "../../src/components/ui/tabs.ts";
import { ListsPageNoDeps } from "../../src/pages/lists.ts";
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

      scene.loaded("lists", []);
      scene.loaded("lists", [groceries]).expectMount(RevealTab({}));
      scene.expect(groceriesTab).toHaveAttribute("aria-selected", "true");

      scene.loaded("lists", [errands, groceries]);
      scene.expect(groceriesTab).toHaveAttribute("aria-selected", "true");

      scene
        .props({ route: AppRoute.Lists({ search: { list: errands.id } }) })
        .expectMount(RevealTab({}));
      scene.expect(errandsTab).toHaveAttribute("aria-selected", "true");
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

    scene.given((model) => model, { lists: [] });
    scene.click(HtmlLocator.role("button", { name: "New list" }));
    scene.resolve(HtmlCommand.Focus, { found: true });
    scene.submit(name);
    scene.resolve(HtmlCommand.Focus, { found: true }).expectNone();
    scene.expect(name).toHaveAttribute("aria-invalid", "true");
  }),
);
