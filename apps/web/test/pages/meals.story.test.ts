import { expect, it } from "@effect/vitest";
import type { DinnerDay } from "@fridgedoor/domain/dinners";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { MealWrite, MealsMessage as Message, dinnerWeek } from "../../src/meals/meal-draft.ts";
import { MealsPageNoDeps, SaveDinnerWrite } from "../../src/pages/meals.ts";
import { AppRoute } from "../../src/routes.ts";

const date = "2026-11-01";

const props = { route: AppRoute.Meals({ search: { date } }) };

it("uses seven calendar dates in the week containing the fall clock change", () => {
  const { from, to, period } = dinnerWeek(date);

  expect({ from, to }).toEqual({ from: "2026-10-26", to: "2026-11-02" });
  expect(period.dateIn(period.index + 1)).toBe("2026-11-08");
});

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
        .send(Message.ChangedMealName({ name: "Bean tacos" }))
        .send(
          Message.ChangedIngredients({
            ingredientText: "  1 can beans\r\n\n6 tortillas\u00856 tortillas",
          }),
        )
        .send(Message.SubmittedDinnerEditor())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual(expected))
        .keepPending(SaveDinnerWrite)
        .send(Message.SubmittedDinnerEditor())
        .expectExact(SaveDinnerWrite)
        .fail(SaveDinnerWrite, "unconfirmed")
        .send(Message.ChangedMealName({ name: "Late input" }))
        .send(Message.RetriedDinnerWrite())
        .expectExact(SaveDinnerWrite)
        .check(({ pending }) => expect(pending[0]?.command.args).toEqual(expected))
        .resolve(SaveDinnerWrite, undefined)
        .loaded("days", [])
        .loaded("meals", []);

      expect(story.model.draft).toBeNull();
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
      .keepPending("currentDinner")
      .send(Message.SubmittedDinnerEditor())
      .expectNone()
      .send(Message.ReviewedDinnerConflict({ version: day.version }))
      .expectNone();

    expect(story.model.draft).toMatchObject({ text: "Leftovers", version: day.version });
    expect(story.model.attempt?.status).toBe("conflict");
  }),
);
