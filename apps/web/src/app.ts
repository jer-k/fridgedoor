import { GetHealth } from "#queries/get-health";
import { Component } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Layer, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Api } from "./services/api.ts";

export const AppNoDeps = Html.component({
  name: "App",
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { health: { query: GetHealth, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.main.class("app").children(
      h.h1("fridgedoor"),
      h.p.class("status").children(
        AsyncResult.match(h.queries.health, {
          onInitial: () => "Connecting…",
          onFailure: () => "Server unavailable",
          onSuccess: ({ value }) => `Connected · ${value.database}`,
        }),
      ),
    ),
});

export const App = AppNoDeps.pipe(
  Component.provide(GetHealth.layer.pipe(Layer.provide(Api.layer))),
);
