import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RecipeLibraryCases, beanTacos, recipeLibraryProps } from "./recipes.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const textbox = (name: string) => HtmlLocator.role("textbox", { name });

it.effect("searches by ingredient, reads a recipe, and saves reordered cooking steps", () =>
  Effect.gen(function* () {
    const library = yield* HtmlPlay.fromCase(RecipeLibraryCases.household);
    const soup = HtmlLocator.role("link", { name: "View recipe for Tomato soup and toast" });
    yield* library.expect(soup).toExist();
    yield* library.type(
      HtmlLocator.role("searchbox", { name: "Search recipes" }),
      "corn tortillas",
    );
    yield* library.expect(soup).toBeAbsent();
    yield* library
      .expect(HtmlLocator.role("link", { name: `View recipe for ${beanTacos.name}` }))
      .toHaveAttribute(
        "href",
        `/meals?recipe=bean-tacos&date=${recipeLibraryProps.route.search.date}`,
      );
    const play = yield* HtmlPlay.fromCase(RecipeLibraryCases.recipe);
    const reader = HtmlLocator.role("region", { name: "Recipe" });
    const editor = HtmlLocator.role("dialog", { name: "Edit meal" });
    yield* play.expect(reader).toExist();
    yield* play
      .expect(Locator.inside(reader, Locator.text("2 limes", { exact: true })))
      .toHaveCount(2);
    yield* play
      .expect(Locator.inside(reader, Locator.text("Prep time 15 min · Portions 4")))
      .toExist();
    yield* play.click(Locator.inside(reader, button("Edit meal")));
    yield* play.expect(editor).toExist();
    yield* play.expect(textbox("Prep time (minutes)")).toHaveAttribute("inputmode", "numeric");
    yield* play.expect(textbox("Portions")).toHaveAttribute("inputmode", "numeric");
    yield* play
      .expect(textbox("Ingredients (optional)"))
      .toHaveValue(beanTacos.ingredients.join("\n"));
    yield* play.expect(textbox("Step 1")).toHaveValue(beanTacos.instructions?.[0] ?? "");
    yield* play.click(button("Move up step 2"));
    yield* play.expect(textbox("Step 1")).toHaveValue("Toast the tortillas on both sides.");
    yield* play.expect(button("Move up step 1")).toBeFocused();
    yield* play.click(button("Add step"));
    yield* play.expect(textbox("Step 4")).toBeFocused();
    yield* play.type(textbox("Step 4"), "Serve immediately.");
    yield* play.expect(textbox("Step 4")).toHaveValue("Serve immediately.");
    yield* play.type(textbox("Prep time (minutes)"), "0");
    yield* play.click(button("Save meal"));
    yield* play.expect(editor).toBeAbsent();

    yield* play.click(Locator.inside(reader, button("Edit meal")));
    yield* play.type(textbox("Step 4"), "Serve tomorrow.");
    yield* play.click(button("Cancel"));
    yield* play.expect(editor).toBeAbsent();
    yield* play.expect(button("Keep editing")).toBeAbsent();

    yield* play
      .expect(Locator.inside(reader, Locator.text("Prep time 0 min · Portions 4")))
      .toExist();
    yield* play
      .expect(Locator.inside(reader, Locator.text("Serve immediately.", { exact: true })))
      .toExist();
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "focuses the first invalid recipe field on submit and clears individual step errors",
  () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(RecipeLibraryCases.household);
      const name = textbox("Meal name");
      const firstStep = textbox("Step 1");
      const secondStep = textbox("Step 2");
      const save = button("Save meal");

      yield* play.click(button("New meal"));
      yield* play.click(button("Add step"));
      yield* play.click(button("Add step"));
      yield* play.click(save);
      yield* play.expect(name).toBeFocused();
      yield* play.expect(name).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(firstStep).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(secondStep).toHaveAttribute("aria-invalid", "true");

      yield* play.type(name, "Chickpea stew");
      yield* play.expect(name).toBeFocused();
      yield* play.expect(name).toHaveAttribute("aria-invalid", false);
      yield* play.click(save);
      yield* play.expect(firstStep).toBeFocused();
      yield* play.expect(firstStep).toHaveAttribute("aria-describedby");
      yield* play.type(firstStep, "Heat the chickpeas.");
      yield* play.expect(firstStep).toBeFocused();
      yield* play.expect(firstStep).toHaveAttribute("aria-invalid", false);
      yield* play.expect(secondStep).toHaveAttribute("aria-invalid", "true");
      yield* play.click(save);
      yield* play.expect(secondStep).toBeFocused();
      yield* play.type(secondStep, "Season and serve.");
      yield* play.expect(secondStep).toHaveAttribute("aria-invalid", false);
      yield* play
        .expect(Locator.text("Check the highlighted recipe fields and try again."))
        .toBeAbsent();
      yield* play.click(save);
      yield* play.expect(HtmlLocator.role("dialog", { name: "New meal" })).toBeAbsent();
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("opens both grocery dialogs in a recipe household with no lists", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.fromCase(RecipeLibraryCases.household);
    yield* play.click(button("Groceries for this week"));
    yield* play.expect(HtmlLocator.role("link", { name: "Lists" })).toExist();
    yield* play.click(button("Close"));
    yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent();
    yield* play.click(HtmlLocator.role("button", { name: /^Dinner actions for /u }));
    yield* play.click(HtmlLocator.role("menuitem", { name: "Add ingredients" }));
    yield* play.expect(Locator.text("Create a list before adding ingredients.")).toExist();
    yield* play.click(button("Close"));
  }).pipe(Effect.provide(TestHost.layer())),
);
