import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { TodayGridCases } from "./dashboard-grid.cases.ts";

const toggle = HtmlLocator.role("switch", { name: "Show meal plan" });

const dinner = HtmlLocator.role("region", { name: "Dinner" });

const departure = HtmlLocator.role("region", { name: "Before you leave" });

it.effect("fills an existing widget when its content arrives and clears it again", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.fromCase(TodayGridCases["meal-plan-hidden"]);

    yield* play.expect(dinner).toBeAbsent();
    yield* play.expect(departure).toExist();
    yield* play.click(toggle);
    yield* play.expect(dinner).toExist();
    yield* play.click(toggle);
    yield* play.expect(dinner).toBeAbsent();
    yield* play.expect(departure).toExist();
  }).pipe(Effect.provide(TestHost.layer())),
);
