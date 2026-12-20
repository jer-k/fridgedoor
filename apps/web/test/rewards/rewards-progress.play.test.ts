import { it } from "@effect/vitest";
import { Effect, Layer, Queue, Stream } from "effect";
import { HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RewardsProgressNoDeps } from "../../src/rewards/rewards-progress.ts";
import { progressAccount, reachedAccount, rewardsProgressReads } from "./rewards-progress.cases.ts";

it.effect("refreshes rewards on household changes without replaying the celebration", () =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<"changed">();
    let account = progressAccount;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RewardsProgressNoDeps, {
        memberId: "ada",
        mode: "routine",
      });

      const celebration = Locator.attr("data-celebrating");

      yield* play.expect(Locator.text("3 stars to go")).toExist();
      account = reachedAccount;
      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(celebration).toExist();

      yield* Queue.offer(changes, "changed");
      yield* Effect.yieldNow;
      yield* TestHost.settle;
      yield* play.expect(celebration).toBeAbsent();
      yield* play.expect(Locator.text("Goal reached!")).toExist();
    }).pipe(
      Effect.provide(
        Layer.merge(
          rewardsProgressReads(() => Effect.sync(() => account), Stream.fromQueue(changes)),
          TestHost.layer(),
        ),
      ),
    );
  }),
);
