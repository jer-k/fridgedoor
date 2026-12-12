import { Id } from "@fridgedoor/domain/calendar";
import { Route } from "effect/ui";
import { Option, Schema } from "effect";

const tasksSearch = {
  view: Schema.optional(Schema.String),
  density: Schema.optional(Schema.Literal("wall")),
};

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
    Tasks: Route.make("/tasks", { search: tasksSearch }),
    Settings: Route.make("/settings", { search: tasksSearch }),
    NotFound: Route.make("/*"),
  },
  Route.redirect("/", redirectToTasks),
);
