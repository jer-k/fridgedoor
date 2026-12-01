import { GetHealth } from "#queries/get-health";
import { Case } from "@effect/ui/testing";
import { DatabaseUnavailable, Health } from "@fridgedoor/domain/health";
import { Effect } from "effect";
import { AppNoDeps } from "../src/app.ts";

export const AppCases = Case.make(AppNoDeps, {
  "connected-sqlite": {
    layer: GetHealth.toLayer(() =>
      Effect.succeed(new Health({ status: "ok", database: "sqlite" })),
    ),
  },
  "connected-pg": {
    layer: GetHealth.toLayer(() => Effect.succeed(new Health({ status: "ok", database: "pg" }))),
  },
  "server-unavailable": {
    layer: GetHealth.toLayer(() => Effect.fail(new DatabaseUnavailable())),
  },
});
