import { RewardsReadFailed } from "#queries/rewards";
import type { MemberRewards, Reward } from "@fridgedoor/domain/rewards";
import { it } from "@effect/vitest";
import { Deferred, Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RewardsProgressNoDeps } from "../../src/rewards/rewards-progress.ts";
import {
  longReward,
  progressAccount,
  reachedAccount,
  rewardsProgressReads,
} from "./rewards-progress.cases.ts";

it.effect("keeps one celebration through a held household refresh and expires it on time", () =>
  Effect.gen(function* () {
    const changes = yield* Queue.unbounded<"changed">();
    const held = yield* Deferred.make<void>();
    let account = progressAccount;
    let beforeRead = Effect.void;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(RewardsProgressNoDeps, {
        memberId: "ada",
        mode: "routine",
      });

      const celebration = Locator.attr("data-celebrating");
      const announcement = HtmlLocator.role("status");
      const progress = HtmlLocator.role("progressbar", { name: "Stars toward your reward goal" });
      const refresh = Queue.offer(changes, "changed").pipe(Effect.andThen(TestHost.settle));

      yield* play.expect(Locator.text("3 stars to go")).toExist();
      account = reachedAccount;
      yield* refresh;
      yield* play.expect(celebration).toExist();
      yield* play.expect(announcement).toHaveText(`Goal reached! ${longReward.name}`);

      yield* TestClock.adjust("2 seconds");
      beforeRead = Deferred.await(held);
      yield* refresh;
      yield* play.expect(Locator.text("Checking your stars…")).toExist();
      yield* play.expect(progress).toBeAbsent();
      yield* play.expect(celebration).toExist();
      yield* play.expect(announcement).toHaveText(`Goal reached! ${longReward.name}`);

      yield* TestClock.adjust("3 seconds");
      yield* play.expect(celebration).toBeAbsent();
      yield* play.expect(announcement).toHaveText("");

      yield* Deferred.succeed(held, undefined);
      yield* play.expect(progress).toExist();
      yield* play.expect(Locator.text("Goal reached!")).toExist();
      yield* play.expect(celebration).toBeAbsent();
    }).pipe(
      Effect.provide(
        Layer.merge(
          rewardsProgressReads(
            () => beforeRead.pipe(Effect.map(() => account)),
            Stream.fromQueue(changes),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect(
  "keeps both failure retries focused while waiting and restores focus after recovery",
  () =>
    Effect.gen(function* () {
      const accountReady = yield* Deferred.make<void>();
      const catalogReady = yield* Deferred.make<void>();
      const failure = Effect.fail(new RewardsReadFailed());
      let readAccount: Effect.Effect<MemberRewards, RewardsReadFailed> = failure;
      let readCatalog: Effect.Effect<ReadonlyArray<Reward>, RewardsReadFailed> = failure;

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(RewardsProgressNoDeps, {
          memberId: "ada",
          mode: "routine",
        });

        const accountRetry = HtmlLocator.role("button", { name: "Refresh rewards" });
        const catalogRetry = HtmlLocator.role("button", { name: "Retry rewards catalog" });
        const browse = HtmlLocator.role("button", { name: "Hide rewards" });
        const heading = HtmlLocator.role("heading", { name: "Rewards progress" });

        yield* play.click(HtmlLocator.role("button", { name: "Browse rewards" }));
        yield* play.expect(catalogRetry).toExist();
        yield* play.focus(catalogRetry);
        readCatalog = Deferred.await(catalogReady).pipe(Effect.as([longReward]));
        yield* play.click(catalogRetry);
        yield* play.expect(catalogRetry).toHaveAttribute("aria-disabled", "true");
        yield* play.expect(catalogRetry).toBeFocused();
        yield* Deferred.succeed(catalogReady, undefined);
        yield* play.expect(catalogRetry).toBeAbsent();
        yield* play.expect(browse).toBeFocused();

        yield* play.focus(accountRetry);
        readAccount = Deferred.await(accountReady).pipe(Effect.as(progressAccount));
        yield* play.click(accountRetry);
        yield* play.expect(accountRetry).toHaveAttribute("aria-disabled", "true");
        yield* play.expect(accountRetry).toBeFocused();
        yield* Deferred.succeed(accountReady, undefined);
        yield* play.expect(accountRetry).toBeAbsent();
        yield* play.expect(heading).toBeFocused();
      }).pipe(
        Effect.provide([
          rewardsProgressReads(
            () => readAccount,
            Stream.never,
            () => readCatalog,
          ),
          TestHost.layer(),
        ]),
      );
    }),
);
