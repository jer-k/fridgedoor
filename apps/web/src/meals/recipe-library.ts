import { SectionHeader } from "#components/section-header";
import type { Meal } from "@fridgedoor/domain/dinners";
import type { Html } from "effect/ui/html";
import { MealsMessage as Message } from "./meal-draft.ts";

type Message = typeof Message.Type;

export function newMealId() {
  return `meal-${crypto.getRandomValues(new Uint32Array(4)).join("-")}`;
}

export function mealLibraryTriggerId<M>(h: Html.H<M>) {
  return h.id("new-meal");
}

export function mealEditorId<M>(h: Html.H<M>) {
  return h.id("meal-editor");
}

export function recipeReaderTriggerId<M>(h: Html.H<M>, mealId: string) {
  return h.id(`read-meal-${mealId}`);
}

export function recipeEditorTriggerId<M>(h: Html.H<M>, mealId: string) {
  return h.id(`edit-meal-${mealId}`);
}

function Card(h: Html.H<Message>, meal: Meal, number: Intl.NumberFormat) {
  const triggerId = recipeReaderTriggerId(h, meal.id);
  const editId = recipeEditorTriggerId(h, meal.id);
  const steps = meal.instructions?.length ?? 0;
  const count = meal.ingredients.length;

  return h.li
    .key(meal.id)
    .class("recipe-card")
    .children(
      h.div.class("recipe-card-heading").children(
        h.h3(meal.name),
        h.button
          .class("editor-button")
          .attrs({
            id: editId,
            "aria-label": `Edit meal ${meal.name}`,
            "aria-haspopup": "dialog",
            "aria-controls": mealEditorId(h),
          })
          .on("click", Message.OpenedMealEditor({ meal, triggerId: editId }))
          .children("Edit meal"),
      ),
      (meal.prepMinutes !== undefined || meal.portions !== undefined) &&
        h.ul
          .class("recipe-card-meta")
          .attr("role", "list")
          .children(
            meal.prepMinutes !== undefined && h.li(`${number.format(meal.prepMinutes)} min prep`),
            meal.portions !== undefined &&
              h.li(
                `${number.format(meal.portions)} ${meal.portions === 1 ? "portion" : "portions"}`,
              ),
          ),
      h.p
        .class("recipe-card-summary")
        .children(
          `${number.format(count)} ${count === 1 ? "ingredient" : "ingredients"}`,
          steps > 0 && ` · ${number.format(steps)} ${steps === 1 ? "step" : "steps"}`,
        ),
      h.div.class("recipe-card-actions").children(
        h.button
          .class("editor-button editor-primary")
          .attrs({
            id: triggerId,
            "aria-label": `View recipe for ${meal.name}`,
            "aria-haspopup": "dialog",
            "aria-controls": mealEditorId(h),
          })
          .on("click", Message.OpenedRecipe({ mealId: meal.id, triggerId }))
          .children("View recipe"),
      ),
    );
}

export function RecipeLibraryHeader(h: Html.H<Message>) {
  const triggerId = mealLibraryTriggerId(h);

  return SectionHeader(h, {
    level: 2,
    title: "Saved meals",
    headingId: h.id("meals-library-heading"),
    action: h.button
      .class("editor-button editor-primary")
      .attrs({
        id: triggerId,
        "aria-haspopup": "dialog",
        "aria-controls": mealEditorId(h),
      })
      .on("click", () => Message.OpenedNewMeal({ mealId: newMealId(), triggerId }))
      .children("New meal"),
  });
}

export function searchRecipes(meals: ReadonlyArray<Meal>, search: string, locale: string) {
  const terms = search.trim().toLocaleLowerCase(locale).split(/\s+/u).filter(Boolean);

  if (terms.length === 0) return meals;

  return meals.filter((meal) => {
    const text = [meal.name, ...meal.ingredients].join("\n").toLocaleLowerCase(locale);

    return terms.every((term) => text.includes(term));
  });
}

export function RecipeLibrary(
  h: Html.H<Message>,
  matches: ReadonlyArray<Meal>,
  count: number,
  locale: string,
) {
  if (count === 0) {
    return h.p
      .class("meals-empty")
      .children("No saved meals yet. Add a meal to start your recipe library.");
  }

  const number = new Intl.NumberFormat(locale);

  return h.div.class("recipe-library-body").children(
    h.p
      .class("recipe-search-count")
      .attr("role", "status")
      .children(
        matches.length === 0
          ? "No recipes match your search."
          : matches.length !== count
            ? `${number.format(matches.length)} of ${number.format(count)} saved meals`
            : `${number.format(count)} ${count === 1 ? "saved meal" : "saved meals"}`,
      ),
    matches.length > 0 &&
      h.ul
        .class("meal-library")
        .attr("role", "list")
        .children(matches.map((meal) => Card(h, meal, number))),
  );
}

export function RecipeSearch(h: Html.H<Message>, search: string) {
  return h.label
    .key("recipe-search")
    .class("editor-field recipe-search")
    .children(
      "Search recipes",
      h.input
        .attrs({ type: "search", placeholder: "Meal name or ingredient" })
        .value(search)
        .on("input", ({ value }) => Message.SearchedRecipes({ search: value })),
    );
}

export function RecipeContent(h: Html.H<Message>, meal: Meal, locale: string, nested = false) {
  const number = new Intl.NumberFormat(locale);
  const heading = nested ? h.h4 : h.h3;

  return h.div
    .class("recipe-content")
    .children(
      h.dl
        .class("recipe-facts")
        .children(
          h.div(
            h.dt("Prep time"),
            h.dd(meal.prepMinutes === undefined ? "—" : `${number.format(meal.prepMinutes)} min`),
          ),
          h.div(
            h.dt("Portions"),
            h.dd(meal.portions === undefined ? "—" : number.format(meal.portions)),
          ),
        ),
      h.div
        .class("recipe-content-columns")
        .children(
          h.section
            .class("recipe-ingredients")
            .children(
              heading.children("Ingredients"),
              meal.ingredients.length === 0
                ? h.p.class("meals-empty").children("No ingredients saved.")
                : h.ul.attr("role", "list").children(meal.ingredients.map((line) => h.li(line))),
            ),
          h.section
            .class("recipe-method")
            .children(
              heading.children("Cooking steps"),
              meal.instructions?.length
                ? h.ol.children(meal.instructions.map((step) => h.li(step)))
                : h.p.class("meals-empty").children("No cooking steps saved."),
            ),
        ),
    );
}
