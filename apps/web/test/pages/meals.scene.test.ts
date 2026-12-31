import { KeepPanelFocus } from "#components/keep-panel-focus";
import { DinnerReadFailed } from "#meals/queries/dinner-read-failed";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { FocusSearch } from "#components/ui/input";
import { KeepLibraryPosition } from "#meals/components/recipe-library";
import { RecipeReturn } from "#meals/components/recipe-page";
import { MealsPageNoDeps } from "#pages/meals";
import { AppRoute } from "#routes";
import { beanTacos } from "../meals/components/recipes.cases.ts";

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
