import { RecipeEdit } from "#domain/recipe-draft";
import { expect, it } from "@effect/vitest";
import type { DinnerDay } from "@fridgedoor/domain/dinners";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import { MealWrite, MealsMessage as Message, dinnerWeek } from "../../src/meals/meal-draft.ts";
import { MealsPageNoDeps, SaveDinnerWrite } from "../../src/pages/meals.ts";
import { DinnerReadFailed } from "../../src/queries/dinners.ts";
import { AppRoute } from "../../src/routes.ts";
import { beanTacos, updatedBeanTacos } from "../meals/recipes.cases.ts";

const date = "2026-11-01";

const props = { timeZone: "UTC", route: AppRoute.Meals({ search: { date } }) };

const changedField = (
  field: "name" | "ingredientText" | "portions" | "prepMinutes",
  value: string,
) => Message.EditedRecipe({ edit: RecipeEdit.cases.ChangedField.make({ field, value }) });

it("uses seven calendar dates in the week containing the fall clock change", () => {
  const { from, to, period } = dinnerWeek(date);

  expect({ from, to }).toEqual({ from: "2026-10-26", to: "2026-11-02" });
  expect(period.dateIn(period.index + 1)).toBe("2026-11-08");
});

it.effect("compares a dinner with the draft opening, not a later household update", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MealsPageNoDeps, props);
    const day: DinnerDay = { date, version: null, dinner: null };
    const open = Message.OpenedDinnerEditor({ day, triggerId: "dinner" });

    story
      .loaded("days", [day])
      .loaded("meals", [beanTacos])
      .send(open)
      .send(Message.PickedMeal({ mealId: beanTacos.id }))
      .send(Message.ClosedDinnerEditor())
      .check(({ model }) => expect(model.discarding).toBe(true))
      .send(Message.SubmittedDinnerEditor())
      .expectNone()
      .send(Message.KeptMealDraft())
      .send(Message.PickedMeal({ mealId: null }))
      .loaded("days", [
        {
          ...day,
          version: "72c2684a-3c8c-4037-9002-73694ac41bd4",
          dinner: { kind: "text", text: "Soup" },
        },
      ])
      .send(Message.ClosedDinnerEditor())
      .check(({ model }) => expect(model.draft).toBeNull())
      .send(open)
      .send(Message.ChangedDinnerText({ text: "Pasta" }))
      .send(Message.CancelledMealDraft())
      .expectNone();
    expect(story.model.draft).toBeNull();
    expect(story.model.discarding).toBe(false);
  }),
);

it.effect(
  "blocks duplicate submissions and retries the original meal ID and ingredient lines",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MealsPageNoDeps, props);

      const expected = {
        write: MealWrite.Meal({
          mealId: "bean-tacos",
          version: null,
          details: {
            name: "Bean tacos",
            ingredients: ["  1 can beans", "6 tortillas", "6 tortillas"],
          },
        }),
      };

      story
        .loaded("days", [])
        .loaded("meals", [])
        .send(Message.OpenedNewMeal({ mealId: "bean-tacos", triggerId: "new-meal" }))
        .send(changedField("name", "Bean tacos"))
        .send(changedField("ingredientText", "  1 can beans\r\n\n6 tortillas\u00856 tortillas"))
        .send(Message.SubmittedDinnerEditor())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual(expected))
        .keepPending(SaveDinnerWrite)
        .send(Message.SubmittedDinnerEditor())
        .expectExact(SaveDinnerWrite)
        .fail(SaveDinnerWrite, "unconfirmed")
        .resolve(HtmlCommand.Focus, { found: true })
        .send(changedField("name", "Late input"))
        .send(Message.RetriedDinnerWrite())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual(expected))
        .resolve(SaveDinnerWrite, undefined)
        .loaded("days", [])
        .loaded("meals", []);

      expect(story.model.draft).toBeNull();
    }),
);

it.effect(
  "replays explicit recipe clears with the original revision after an unconfirmed reply",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MealsPageNoDeps, props);

      const expected = {
        write: MealWrite.Meal({
          mealId: beanTacos.id,
          version: beanTacos.version,
          details: {
            name: beanTacos.name,
            ingredients: beanTacos.ingredients,
            instructions: [],
            prepMinutes: null,
          },
        }),
      };

      story
        .loaded("days", [])
        .loaded("meals", [beanTacos])
        .send(Message.OpenedMealEditor({ meal: beanTacos, triggerId: "meal" }))
        .loaded("currentMeal", beanTacos)
        .send(changedField("prepMinutes", ""));

      for (const id of [0, 1, 2]) {
        story
          .send(Message.EditedRecipe({ edit: RecipeEdit.cases.RemovedStep.make({ id }) }))
          .resolve(HtmlCommand.Focus, { found: true });
      }

      story
        .send(Message.SubmittedDinnerEditor())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual(expected))
        .fail(SaveDinnerWrite, "unconfirmed")
        .resolve(HtmlCommand.Focus, { found: true })
        .loaded("days", [])
        .loaded("meals", [updatedBeanTacos])
        .loaded("currentMeal", updatedBeanTacos)
        .send(Message.ClosedDinnerEditor())
        .check(({ model }) => expect(model.discarding).toBe(true))
        .send(Message.RetriedDinnerWrite())
        .expectNone()
        .send(Message.KeptMealDraft())
        .send(Message.RetriedDinnerWrite())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual(expected))
        .resolve(SaveDinnerWrite, undefined)
        .loaded("days", [])
        .loaded("meals", [updatedBeanTacos])
        .loaded("currentMeal", updatedBeanTacos);

      expect(story.model.draft).toBeNull();
    }),
);

it.effect("reviews only a settled recipe revision and rebases untouched fields before saving", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MealsPageNoDeps, props);

    const latest = {
      ...updatedBeanTacos,
      version: "90095d62-35d2-4a1c-8bb8-50f793ba137b",
      portions: 6,
    };

    story
      .loaded("days", [])
      .loaded("meals", [beanTacos])
      .send(Message.OpenedMealEditor({ meal: beanTacos, triggerId: "meal" }))
      .loaded("currentMeal", beanTacos)
      .send(changedField("name", "Friday tacos"))
      .send(changedField("prepMinutes", ""))
      .send(Message.SubmittedDinnerEditor())
      .fail(SaveDinnerWrite, "conflict")
      .resolve(HtmlCommand.Focus, { found: true })
      .expectNone()
      .send(Message.SubmittedDinnerEditor())
      .expectExact(HtmlCommand.Focus)
      .resolve(HtmlCommand.Focus, { found: true })
      .loaded("days", [])
      .loaded("meals", [updatedBeanTacos])
      .loaded("currentMeal", updatedBeanTacos, { waiting: true })
      .send(Message.ReviewedRecipeChange({ version: updatedBeanTacos.version, keepEdits: true }))
      .expectNone()
      .loaded("currentMeal", latest)
      .send(Message.ReviewedRecipeChange({ version: updatedBeanTacos.version, keepEdits: true }))
      .expectNone()
      .send(Message.ReviewedRecipeChange({ version: latest.version, keepEdits: true }))
      .resolve(HtmlCommand.Focus, { found: true })
      .resolve(HtmlCommand.ScrollIntoView, { found: true });

    expect(story.model.draft).toMatchObject({
      recipe: {
        name: "Friday tacos",
        prepMinutes: "",
        portions: "6",
        steps: latest.instructions?.map((text) => expect.objectContaining({ text })),
      },
    });

    story
      .send(Message.SubmittedDinnerEditor())
      .expectExact(SaveDinnerWrite)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          write: MealWrite.Meal({
            mealId: latest.id,
            version: latest.version,
            details: { name: "Friday tacos", ingredients: latest.ingredients, prepMinutes: null },
          }),
        }),
      )
      .resolve(SaveDinnerWrite, undefined)
      .loaded("days", [])
      .loaded("meals", [latest])
      .loaded("currentMeal", latest);
  }),
);

it.effect(
  "holds the draft and blocks an overwrite when a remote meal edit arrives before save",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MealsPageNoDeps, props);

      story
        .loaded("days", [])
        .loaded("meals", [beanTacos])
        .send(Message.OpenedMealEditor({ meal: beanTacos, triggerId: "meal" }))
        .loaded("currentMeal", beanTacos)
        .send(changedField("portions", "2"))
        .loaded("meals", [updatedBeanTacos])
        .loaded("currentMeal", updatedBeanTacos)
        .loaded("currentMeal", updatedBeanTacos, { waiting: true })
        .loadFailed("currentMeal", new DinnerReadFailed())
        .send(Message.SubmittedDinnerEditor())
        .resolve(HtmlCommand.Focus, { found: true })
        .expectNone();

      expect(story.model.draft).toMatchObject({ recipe: { portions: "2", base: beanTacos } });

      story
        .send(Message.ReviewedRecipeChange({ version: updatedBeanTacos.version, keepEdits: false }))
        .resolve(HtmlCommand.Focus, { found: true })
        .resolve(HtmlCommand.ScrollIntoView, { found: true });

      expect(story.model.draft).toMatchObject({
        recipe: {
          portions: updatedBeanTacos.portions?.toString(),
          base: updatedBeanTacos,
        },
      });
    }),
);

it.effect("clears a planned meal using the date revision and holds the draft after conflict", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MealsPageNoDeps, props);

    const day: DinnerDay = {
      date,
      version: "d05bdc5b-61d1-4363-9c81-aed1d2c7a2d5",
      dinner: {
        kind: "meal",
        meal: {
          id: "bean-tacos",
          name: "Bean tacos",
          ingredients: [],
          version: "07afba98-fe20-459e-8b4f-bcd26fbdd968",
        },
      },
    };

    story
      .loaded("days", [day])
      .loaded("meals", [])
      .send(Message.OpenedDinnerEditor({ day, triggerId: "edit-dinner" }))
      .send(Message.PickedMeal({ mealId: null }))
      .send(Message.ChangedDinnerText({ text: "Leftovers" }))
      .send(Message.ClickedClearDinner())
      .expectExact(SaveDinnerWrite)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          write: MealWrite.Dinner({ date, payload: { version: day.version, dinner: null } }),
        }),
      )
      .fail(SaveDinnerWrite, "conflict")
      .resolve(HtmlCommand.Focus, { found: true })
      .keepPending("currentDinner")
      .send(Message.SubmittedDinnerEditor())
      .expectNone()
      .send(Message.ReviewedDinnerConflict({ version: day.version }))
      .expectNone();

    expect(story.model.draft).toMatchObject({ text: "Leftovers", version: day.version });
    expect(story.model.attempt?.status).toBe("conflict");
  }),
);

it.effect(
  "saves the listed revision when the first detail read waits and fails with an older cached value",
  () =>
    Effect.gen(function* () {
      const story = yield* Story.make(MealsPageNoDeps, props);

      story
        .loaded("days", [])
        .loaded("meals", [updatedBeanTacos])
        .send(Message.OpenedMealEditor({ meal: updatedBeanTacos, triggerId: "meal" }))
        .loaded("currentMeal", beanTacos, { waiting: true })
        .send(changedField("portions", "2"))
        .loadFailed("currentMeal", new DinnerReadFailed())
        .expectNone()
        .send(Message.SubmittedDinnerEditor())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) =>
          expect(pending[0]?.command.args).toMatchObject({
            write: { version: updatedBeanTacos.version, details: { portions: 2 } },
          }),
        )
        .resolve(SaveDinnerWrite, undefined)
        .loaded("days", [])
        .loaded("meals", [{ ...updatedBeanTacos, portions: 2 }])
        .loaded("currentMeal", { ...updatedBeanTacos, portions: 2 });

      expect(story.model.recipeConflict).toBeNull();
    }),
);

it.effect("rebases only edits made after a lost create and a peer update", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MealsPageNoDeps, props);

    story
      .loaded("days", [])
      .loaded("meals", [])
      .send(Message.OpenedNewMeal({ mealId: beanTacos.id, triggerId: "add" }))
      .send(changedField("name", beanTacos.name))
      .send(changedField("ingredientText", beanTacos.ingredients.join("\n")))
      .send(changedField("prepMinutes", "015"))
      .send(Message.SubmittedDinnerEditor())
      .fail(SaveDinnerWrite, "unconfirmed")
      .resolve(HtmlCommand.Focus, { found: true })
      .send(Message.RetriedDinnerWrite())
      .fail(SaveDinnerWrite, "conflict")
      .resolve(HtmlCommand.Focus, { found: true })
      .loaded("currentMeal", updatedBeanTacos)
      .send(changedField("portions", "2"))
      .send(Message.ReviewedRecipeChange({ version: updatedBeanTacos.version, keepEdits: true }))
      .resolve(HtmlCommand.Focus, { found: true })
      .resolve(HtmlCommand.ScrollIntoView, { found: true })
      .send(Message.SubmittedDinnerEditor())
      .expectExact(SaveDinnerWrite)
      .check(({ pending }) =>
        expect(pending[0]?.command.args).toEqual({
          write: MealWrite.Meal({
            mealId: updatedBeanTacos.id,
            version: updatedBeanTacos.version,
            details: {
              name: updatedBeanTacos.name,
              ingredients: updatedBeanTacos.ingredients,
              portions: 2,
            },
          }),
        }),
      )
      .resolve(SaveDinnerWrite, undefined)
      .loaded("days", [])
      .loaded("meals", [{ ...updatedBeanTacos, portions: 2 }])
      .loaded("currentMeal", { ...updatedBeanTacos, portions: 2 });
  }),
);

it.effect("keeps the unsaved recipe draft through a list failure and recovery", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(MealsPageNoDeps, props);

    story
      .loaded("days", [])
      .loaded("meals", [beanTacos])
      .send(Message.OpenedNewMeal({ mealId: "fresh", triggerId: "new-meal" }))
      .send(changedField("name", "An unsaved recipe"));

    const draft = story.model.draft;

    story.loadFailed("meals", new DinnerReadFailed({ unreachable: true }));
    expect(story.model.draft).toEqual(draft);
    story.loaded("meals", [updatedBeanTacos]);
    expect(story.model.draft).toEqual(draft);
  }),
);
