import { KeepPanelFocus } from "#components/keep-panel-focus";
import { DinnerReadFailed } from "#queries/dinners";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { FocusSearch } from "../../src/components/ui/input.ts";
import { KeepLibraryPosition } from "../../src/meals/recipe-library.ts";
import { RecipeReturn } from "../../src/meals/recipe-page.ts";
import { MealsPageNoDeps } from "../../src/pages/meals.ts";
import { AppRoute } from "../../src/routes.ts";
import { beanTacos } from "../meals/recipes.cases.ts";

it.effect("shows the saved recipe library alongside a failed dinner plan", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(MealsPageNoDeps, {
      route: AppRoute.Meals({ search: { date: "2026-12-22" } }),
      timeZone: "UTC",
    });

    const recipe = HtmlLocator.role("heading", { name: beanTacos.name });
    const alert = HtmlLocator.role("alert");

    scene
      .expectMount(RecipeReturn({ recipe: null, ready: false, week: "2026-12-21", search: "" }))
      .loaded("meals", [beanTacos])
      .expect(recipe)
      .toExist()
      .expect(HtmlLocator.role("button", { name: /Add dinner for/ }))
      .toBeAbsent()
      .loadFailed("meals", new DinnerReadFailed({ unreachable: true }))
      .loadFailed("days", new DinnerReadFailed())
      .expectMount(KeepPanelFocus({ controls: ["error"] }))
      .expectMount(FocusSearch({}))
      .expectMount(KeepLibraryPosition({ plan: "error" }))
      .expect(recipe)
      .toExist()
      .expect(alert)
      .toHaveText("Couldn’t load dinner plan.");

    scene
      .loadFailed("meals", new DinnerReadFailed({ permanent: true }))
      .expect(recipe)
      .toBeAbsent();
  }),
);
