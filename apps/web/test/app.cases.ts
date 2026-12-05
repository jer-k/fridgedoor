import { Router } from "effect/ui";
import { Case } from "effect/ui/testing";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { AppRoute } from "../src/routes.ts";
import { AppNoDeps } from "../src/app.ts";

const props = { route: AppRoute.NotFound({ params: { "*": "missing" } }) };

export const AppCases = Case.make(AppNoDeps, {
  "page-not-found": {
    props,
    layer: Layer.mergeAll(
      Router.memory({ routes: AppRoute, url: "/missing" }),
      FetchHttpClient.layer,
    ),
  },
});
