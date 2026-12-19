import { FridgedoorApi } from "@fridgedoor/domain/api";
import { Effect } from "effect";
import { HttpApiBuilder } from "effect/http-api";
import { WeekGroceriesService } from "./groceries-service.ts";
import { DinnerStore } from "./store.ts";

export const DinnersHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "dinners",
  Effect.fn(function* (handlers) {
    const store = yield* DinnerStore;
    const groceries = yield* WeekGroceriesService;

    return handlers
      .handle("list", ({ query }) => store.listDinners(query.from, query.to))
      .handle("get", ({ params }) => store.getDinner(params.date))
      .handle("set", ({ params, payload }) => store.setDinner(params.date, payload))
      .handle("reviewWeekGroceries", ({ payload }) => groceries.review(payload))
      .handle("commitWeekGroceries", ({ payload }) => groceries.commit(payload));
  }),
);

export const MealsHandlers = HttpApiBuilder.group(
  FridgedoorApi,
  "meals",
  Effect.fn(function* (handlers) {
    const store = yield* DinnerStore;

    return handlers
      .handle("list", store.listMeals)
      .handle("get", ({ params }) => store.getMeal(params.mealId))
      .handle("create", ({ payload: { id, ...details } }) => store.createMeal(id, details))
      .handle("update", ({ params, payload: { version, ...details } }) =>
        store.writeMeal(params.mealId, details, version),
      );
  }),
);
