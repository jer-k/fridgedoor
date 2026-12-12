import { Route } from "effect/ui";
import { Option, Schema } from "effect";
import { Id } from "@fridgedoor/domain/calendar";
import { CalendarDate } from "./calendar/day-range.ts";

const tasksSearch = {
  view: Schema.optional(Schema.String),
  density: Schema.optional(Schema.Literal("wall")),
};

export const HouseholdCalendarView = Schema.Literals(["agenda", "day", "week", "month"]);

const readViewId = Schema.decodeUnknownOption(Schema.String);

const redirectToTasks: Route.Redirect["to"] = (_, search) =>
  AppRoute.Tasks({
    search: {
      view: Option.getOrUndefined(readViewId(search["view"])),
      density: search["density"] === "wall" ? "wall" : undefined,
    },
  });

export const AppRoute = Route.union(
  {
    Today: Route.make("/today", { search: { ...tasksSearch, member: Schema.optional(Id) } }),
    Calendar: Route.make("/calendar", {
      search: {
        ...tasksSearch,
        date: Schema.optional(CalendarDate),
        calendarView: Schema.optional(HouseholdCalendarView),
        member: Schema.optional(Id),
      },
    }),
    Tasks: Route.make("/tasks", { search: tasksSearch }),
    Settings: Route.make("/settings", { search: tasksSearch }),
    NotFound: Route.make("/*"),
  },
  Route.redirect("/", redirectToTasks),
);

export const CalendarRoute = AppRoute.subset(["Calendar"]);
