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

it("parses a Today member ID and keeps only task preferences on the home route", () => {
  const search = { view: "by-person", density: "wall" } as const;

  expect(AppRoute.parse("/today?view=by-person&density=wall&member=alex%20%26%20sam")).toEqual(
    Option.some(AppRoute.Today({ search: { ...search, member: "alex & sam" } })),
  );
  expect(AppRoute.parse("/?view=by-person&density=wall&member=ada")).toEqual(
    Option.some(AppRoute.Home({ search })),
  );
});

it("round-trips a specific shared list with the task and wall preferences", () => {
  const search = { list: "groceries-1", view: "by-person", density: "wall" } as const;
  const route = AppRoute.Lists({ search });

  expect(AppRoute.parse(AppRoute.print(route))).toEqual(Option.some(route));
  expect(Option.getOrThrow(AppRoute.resolve("/lists?list=invalid%2Fid")).invalid).toEqual(["list"]);
});

it("round-trips the Calendar URL and removes invalid or repeated Calendar inputs", () => {
  const search = {
    view: "by-person",
    density: "wall",
    date: "2026-12-12",
    member: "Ada + Lee",
  } as const;

  for (const calendarView of ["agenda", "day", "week", "month", "people"] as const) {
    const route = AppRoute.Calendar({ search: { ...search, calendarView } });

    expect(AppRoute.parse(AppRoute.print(route))).toEqual(Option.some(route));
  }

  const badLink = AppRoute.resolve(
    "/calendar?date=2026-02-29&calendarView=fortnight&member=ada&member=max&view=by-person&density=wall",
  );

  expect(Option.getOrThrow(badLink)).toMatchObject({
    invalid: ["date", "calendarView", "member"],
    route: AppRoute.Calendar({ search: { view: "by-person", density: "wall" } }),
  });
});
