import { Route } from "effect/ui";
import { Schema } from "effect";
import { MealId } from "@fridgedoor/domain/dinners";
import { Id } from "@fridgedoor/domain/shared";
import { DisplayDensity } from "@fridgedoor/domain/displays";
import { ListId } from "@fridgedoor/domain/lists";
import { CalendarDate } from "#domain/calendars/day-range";

const tasksSearch = {
  view: Schema.optional(Schema.String),
  density: Schema.optional(Schema.Literal("wall")),
};

export const HouseholdCalendarView = Schema.Literals(["agenda", "day", "week", "month", "people"]);

export const AppRoute = Route.union({
  Home: Route.make("/", { search: { ...tasksSearch, density: Schema.optional(DisplayDensity) } }),
  Today: Route.make("/today", { search: { ...tasksSearch, member: Schema.optional(Id) } }),
  Calendar: Route.make("/calendar", {
    search: {
      ...tasksSearch,
      date: Schema.optional(CalendarDate),
      calendarView: Schema.optional(HouseholdCalendarView),
      chores: Schema.optional(Schema.Literal("show")),
      member: Schema.optional(Id),
    },
  }),
  Tasks: Route.make("/tasks", { search: tasksSearch }),
  Lists: Route.make("/lists", { search: { ...tasksSearch, list: Schema.optional(ListId) } }),
  Meals: Route.make("/meals", {
    search: {
      ...tasksSearch,
      recipe: Schema.optional(MealId),
      date: Schema.optional(CalendarDate),
    },
  }),
  Admin: Route.make("/admin", { search: tasksSearch }),
  Settings: Route.make("/settings", { search: tasksSearch }),
  NotFound: Route.make("/*"),
});

export const CalendarRoute = AppRoute.subset(["Calendar"]);

export const MealsRoute = AppRoute.subset(["Meals"]);
