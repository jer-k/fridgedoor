import { expect, it } from "@effect/vitest";
import { Effect, Option } from "effect";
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

it("parses a Today member ID and keeps only task preferences in the home redirect", () => {
  const search = { view: "by-person", density: "wall" } as const;

  expect(AppRoute.parse("/today?view=by-person&density=wall&member=alex%20%26%20sam")).toEqual(
    Option.some(AppRoute.Today({ search: { ...search, member: "alex & sam" } })),
  );
  expect(AppRoute.parse("/?view=by-person&density=wall&member=ada")).toEqual(
    Option.some(AppRoute.Tasks({ search })),
  );
});
