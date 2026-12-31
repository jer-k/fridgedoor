/// <reference types="vite/client" />

import { describe, expect, it } from "@effect/vitest";
import { Cause, Predicate } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";

const modules = import.meta.glob("../../../src/*/queries/*.ts", {
  eager: true,
});

const queries = Object.entries(Object.assign({}, ...Object.values(modules))).filter(([, value]) =>
  Predicate.hasProperty(value, Query.TypeId),
);

const byName = new Map(queries);

const missing = ["missing"];

const permanent = [{ permanent: true }];

const storage = [{ reason: "storage" }];

const failureOnly = {
  AllowanceHistory: [],
  GetAdminAccess: [],
  GetDeparturePreparation: permanent,
  GetDinnerDay: [],
  GetDisplay: storage,
  GetDisplayAppearance: storage,
  GetDisplayScreensaver: storage,
  GetEventReminderException: permanent,
  GetEventTravel: permanent,
  GetGroupedList: [{ missing: true }],
  GetHealth: [],
  GetHouseholdTimeZone: [],
  GetIngredientDestination: missing,
  GetIngredientMeal: missing,
  GetListTemplate: missing,
  GetMeal: permanent,
  GetMemberRewards: permanent,
  GetNightSchedule: storage,
  GetRecognitionReview: [],
  GetReminderSettings: [],
  GetSharedList: [{ missing: true }],
  GetStoredEvent: permanent,
  GetTaskRoutine: permanent,
  GetTodayLayout: storage,
  GetWeatherSettings: [],
  GetWeekGroceries: ["missing", "invalid"],
  ListAllowances: [],
  ListAnnouncements: [],
  ListCalendars: [],
  ListCountdowns: [],
  ListDeparturePreparation: permanent,
  ListDepartures: permanent,
  ListDinnerDays: permanent,
  ListEventOccurrences: permanent,
  ListIcsFeedAliases: [],
  ListIngredientDestinations: [],
  ListKitchenTimers: [],
  ListMeals: [],
  ListMembers: [],
  ListPreparationChoices: permanent,
  ListRewardReceipts: [],
  ListRewards: [],
  ListSharedLists: [],
  ListTaskOccurrences: permanent,
  ListTaskViews: [],
  ListTasks: [],
  ListTemplates: [],
  ReadTaskStreaks: permanent,
  ReviewAllowances: permanent,
};

const exceptions = {
  CheckSeriesOccurrence: [undefined, undefined],
  GetWeather: ["5 seconds", "1 minute"],
  ListReminders: [20_000, 20_000],
};

function interval(name: string, result: AsyncResult.AsyncResult<unknown, unknown>) {
  const query = byName.get(name);

  if (!Predicate.hasProperty(query, Query.TypeId)) throw new Error(`Missing query ${name}`);
  const definition = query[Query.TypeId];

  if (!Predicate.hasProperty(definition, "refetchInterval")) return undefined;
  const setting = definition.refetchInterval;

  return Predicate.isFunction(setting) ? setting(result, {}) : setting;
}

type ReadError =
  | string
  | { readonly permanent: boolean }
  | { readonly missing: boolean }
  | { readonly reason: string };

const failed = (error: ReadError) => AsyncResult.failure(Cause.fail(error));

describe("watched query retry policies", () => {
  it("has a decision for each query export", () => {
    expect([...byName.keys()].sort()).toEqual(
      [...Object.keys(failureOnly), ...Object.keys(exceptions)].sort(),
    );
  });

  it.each(Object.entries(failureOnly))("%s retries transient failure only", (name, terminal) => {
    expect(interval(name, failed("unavailable"))).toBe("5 seconds");
    expect(interval(name, AsyncResult.success(null))).toBeUndefined();

    for (const error of terminal) expect(interval(name, failed(error))).toBeUndefined();
  });

  it.each(Object.entries(exceptions))("%s has its own interval", (name, [failure, success]) => {
    expect(interval(name, failed("unavailable"))).toBe(failure);
    expect(interval(name, AsyncResult.success({ status: "available" }))).toBe(success);
  });

  it("pauses the weather poll while weather is disabled", () => {
    expect(interval("GetWeather", AsyncResult.success({ status: "disabled" }))).toBeUndefined();
  });
});
