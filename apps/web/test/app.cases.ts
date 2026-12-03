import { GetHealth } from "#queries/get-health";
import { Router } from "@effect/ui";
import { Case } from "@effect/ui/testing";
import { DatabaseUnavailable, Health } from "@fridgedoor/domain/health";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { AppRoute } from "../src/routes.ts";
import { AppNoDeps } from "../src/app.ts";

const props = { route: AppRoute.NotFound({ params: { "*": "missing" } }) };

const platform = Layer.mergeAll(
  Router.memory({ routes: AppRoute, url: AppRoute.NotFound.href({ params: { "*": "missing" } }) }),
  FetchHttpClient.layer,
);

export const AppCases = Case.make(AppNoDeps, {
  "connected-sqlite": {
    props,
    layer: GetHealth.toLayer(() =>
      Effect.succeed(new Health({ status: "ok", database: "sqlite" })),
    ).pipe(Layer.provideMerge(platform)),
  },
  "connected-pg": {
    props,
    layer: GetHealth.toLayer(() =>
      Effect.succeed(new Health({ status: "ok", database: "pg" })),
    ).pipe(Layer.provideMerge(platform)),
  },
  "server-unavailable": {
    props,
    layer: GetHealth.toLayer(() => Effect.fail(new DatabaseUnavailable())).pipe(
      Layer.provideMerge(platform),
    ),
  },
});
