import { GetHealth } from "#queries/get-health";
import { Component, Router, UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { TasksPage } from "./pages/tasks.ts";
import { AppRoute } from "./routes.ts";
import { Api } from "./services/api.ts";

const AppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute }),
  message: AppMessage,
  queries: { health: { query: GetHealth, args: () => ({}) } },
}).make({
  init: ({ props }) => ({ route: props.route }),
  update: { ChangedRoute: ($, { route }) => $.evolve({ route }) },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
  ],
  view: (h, { route }) =>
    h.main.class("app").children(
      h.header.class("app-header").children(
        h.h1("fridgedoor"),
        h.p.class("status").children(
          AsyncResult.match(h.queries.health, {
            onInitial: () => "Connecting…",
            onFailure: () => "Server unavailable",
            onSuccess: ({ value }) => `Connected · ${value.database}`,
          }),
        ),
      ),
      AppRoute.match(route, {
        Tasks: (route) => TasksPage(h, { props: { route } }),
        NotFound: () =>
          h.section(
            h.h2("Page not found"),
            h.a.attr("href", AppRoute.Tasks.href()).children("Open tasks"),
          ),
      }),
    ),
});

export const App = AppNoDeps.pipe(
  Component.provide(GetHealth.layer.pipe(Layer.provide(Api.layer))),
);
