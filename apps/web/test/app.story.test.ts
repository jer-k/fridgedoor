import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Story } from "effect/ui/testing";
import { AppMessage, AppNoDeps } from "../src/app.ts";
import { AppRoute } from "../src/routes.ts";

it.effect("uses the changed route for shell navigation without losing the task view", () =>
  Effect.gen(function* () {
    const search = { view: "by-time-of-day", density: "wall" } as const;
    const route = AppRoute.Settings({ search });
    const story = yield* Story.make(AppNoDeps, { route: AppRoute.Tasks({ search }) });

    story
      .send(AppMessage.ChangedRoute({ route }))
      .expectNone()
      .check(({ model }) => expect(model.route).toEqual(route));
  }),
);
