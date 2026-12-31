import type { DinnerDay, Meal } from "@fridgedoor/domain/dinners";
import { Effect, Layer, Stream, type Types } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Router } from "effect/ui";
import { Case } from "effect/ui/testing";
import { MealWrite } from "#meals/components/meal-draft";
import { MealsPageNoDeps, RefreshMeals, SaveDinnerWrite } from "#pages/meals";
import { GetDinnerDay } from "#meals/queries/get-dinner-day";
import { GetMeal } from "#meals/queries/get-meal";
import { ListDinnerDays } from "#meals/queries/list-dinner-days";
import { ListMeals } from "#meals/queries/list-meals";
import { DinnerReadFailed } from "#meals/queries/dinner-read-failed";
import { AppRoute } from "#routes";
import { HouseholdChanges } from "#household-changes/services/household-changes";

export const beanTacos: Meal = {
  id: "bean-tacos",
  version: "07afba98-fe20-459e-8b4f-bcd26fbdd968",
  name: "Crispy bean tacos",
  prepMinutes: 15,
  portions: 4,
  ingredients: ["1 can black beans", "  6 corn tortillas", "2 limes", "2 limes"],
  instructions: [
    "Drain and rinse the beans.\nWarm them in a skillet with a splash of water.",
    "Toast the tortillas on both sides.",
    "Fill each tortilla and finish with lime.",
  ],
};

export const updatedBeanTacos: Meal = {
  ...beanTacos,
  version: "ec3cfa92-972f-4254-b35a-62cc0f02564f",
  name: "Skillet tacos",
  ingredients: ["1 can pinto beans", "  6 corn tortillas", "2 limes", "2 limes"],
  instructions: [
    "Warm the beans and toast the tortillas.",
    "Fill the tortillas.",
    "Serve with lime.",
  ],
};

const roastChicken: Meal = {
  id: "roast-chicken",
  version: "d05bdc5b-61d1-4363-9c81-aed1d2c7a2d5",
  name: "Sunday roast chicken",
  prepMinutes: 20,
  portions: 6,
  ingredients: ["1 whole chicken", "1 lemon", "3 sprigs rosemary"],
  instructions: ["Season the chicken with lemon and rosemary.", "Roast until cooked through."],
};

const tomatoSoup: Meal = {
  id: "tomato-soup",
  version: "5878d640-a7dc-445c-984b-11b72df7aedc",
  name: "Tomato soup and toast",
  ingredients: [],
};

const date = "2026-12-02";

export const recipeLibraryProps = { timeZone: "UTC", route: AppRoute.Meals({ search: { date } }) };

const fakeData = Layer.unwrap(
  Effect.sync(() => {
    const library = new Map([beanTacos, roastChicken, tomatoSoup].map((meal) => [meal.id, meal]));

    const planner = new Map<string, DinnerDay>([
      [
        date,
        {
          date,
          version: "42a01506-6f87-4af6-9d30-cb1ceba94425",
          dinner: { kind: "meal", meal: beanTacos },
        },
      ],
    ]);

    const getDinner = (day: string): DinnerDay => {
      const slot = planner.get(day) ?? { date: day, version: null, dinner: null };

      if (slot.dinner?.kind !== "meal") return slot;

      return {
        ...slot,
        dinner: { kind: "meal", meal: library.get(slot.dinner.meal.id) ?? slot.dinner.meal },
      };
    };

    const http = HttpClient.make((request, url) =>
      Effect.sync(() => {
        const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

        if (url.pathname === "/api/changes") {
          return respond(
            new Response(new ReadableStream(), {
              headers: { "content-type": "text/event-stream" },
            }),
          );
        }

        if (url.pathname === "/api/lists") return respond(Response.json([]));

        const meal = library.get(url.pathname.slice("/api/meals/".length));

        if (url.pathname.startsWith("/api/meals/") && meal !== undefined) {
          return respond(Response.json(meal));
        }

        throw new Error(`Unexpected recipe fixture request ${url.pathname}`);
      }),
    ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

    return Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: AppRoute.print(recipeLibraryProps.route) }),
      Layer.succeed(HttpClient.HttpClient, http),
      RefreshMeals.layer,
      Layer.succeed(HouseholdChanges, Stream.never),
      ListMeals.toLayer(() => Effect.sync(() => Array.from(library.values()))),
      GetMeal.toLayer(({ mealId }) =>
        Effect.suspend(() => {
          const meal = library.get(mealId);

          return meal === undefined ? Effect.fail(new DinnerReadFailed()) : Effect.succeed(meal);
        }),
      ),
      ListDinnerDays.toLayer((range) =>
        Effect.sync(() => {
          const start = Temporal.PlainDate.from(range.from);
          const days = start.until(range.to).days;

          return Array.from({ length: days }, (_, index) =>
            getDinner(start.add({ days: index }).toString()),
          );
        }),
      ),
      GetDinnerDay.toLayer(({ date }) => Effect.sync(() => getDinner(date))),
      SaveDinnerWrite.toLayer(({ write }) =>
        Effect.gen(function* () {
          const version = crypto.randomUUID();

          if (MealWrite.guards.Dinner(write)) {
            const { dinner } = write.payload;
            const meal = dinner?.kind === "meal" ? library.get(dinner.mealId) : undefined;

            if (getDinner(write.date).version !== write.payload.version)
              return yield* Effect.fail("conflict" as const);

            if (dinner?.kind === "meal" && meal === undefined)
              return yield* Effect.fail("missing" as const);

            planner.set(write.date, {
              date: write.date,
              version,
              dinner:
                dinner?.kind === "meal" && meal !== undefined
                  ? { kind: "meal", meal }
                  : dinner?.kind === "text"
                    ? dinner
                    : null,
            });

            return;
          }

          const original = library.get(write.mealId);
          const { details } = write;

          if (write.version !== (original?.version ?? null))
            return yield* Effect.fail("conflict" as const);

          const instructions = details.instructions ?? original?.instructions;

          const prepMinutes =
            details.prepMinutes === undefined ? original?.prepMinutes : details.prepMinutes;

          const portions = details.portions === undefined ? original?.portions : details.portions;

          const meal: Types.Mutable<Meal> = {
            id: write.mealId,
            version,
            name: details.name,
            ingredients: details.ingredients ?? [],
          };

          if (instructions?.length) meal.instructions = instructions;

          if (prepMinutes != null) meal.prepMinutes = prepMinutes;

          if (portions != null) meal.portions = portions;

          library.set(write.mealId, meal);
        }),
      ),
    );
  }),
);

export const RecipeLibraryCases = Case.make(MealsPageNoDeps, {
  household: { props: recipeLibraryProps, layer: fakeData },
  recipe: {
    props: {
      ...recipeLibraryProps,
      route: AppRoute.Meals({ search: { date, recipe: beanTacos.id } }),
    },
    layer: fakeData,
  },
});
