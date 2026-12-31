import { RewardsReadFailed } from "#rewards/queries/reward-read";
import type { MemberRewards, Reward } from "@fridgedoor/domain/rewards";
import { it } from "@effect/vitest";
import { Deferred, Effect, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { RewardsProgressNoDeps } from "#rewards/components/rewards-progress";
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
      yield* play.expect(Locator.attr("aria-busy", "true")).toExist();
      yield* play.expect(progress).toExist();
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
        rewardsProgressReads(
          () => beforeRead.pipe(Effect.map(() => account)),
          Stream.fromQueue(changes),
        ),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect.each(["manual", "SSE", "timer"] as const)(
  "announces failures and restores focus after retrying (%s)",
  (retry) =>
    Effect.gen(function* () {
      const changes = yield* Queue.unbounded<"ready">();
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
        const alert = HtmlLocator.role("alert");
        const accountError = Locator.inside(alert, Locator.text("Couldn’t check your stars."));

        const catalogError = Locator.inside(
          alert,
          Locator.text("Couldn’t load available rewards."),
        );

        const reconnected = Queue.offer(changes, "ready").pipe(Effect.andThen(TestHost.settle));
        const automatic = retry === "SSE" ? reconnected : TestClock.adjust("5 seconds");
        const requested = Locator.text("Refreshing rewards…", { exact: true });

        yield* play.click(HtmlLocator.role("button", { name: "Show rewards" }));
        yield* play.expect(accountError).toExist();
        yield* play.expect(catalogError).toExist();
        yield* play.focus(catalogRetry);
        readCatalog = Deferred.await(catalogReady).pipe(Effect.as([longReward]));
        yield* retry === "manual" ? play.click(catalogRetry) : automatic;
        yield* play
          .expect(catalogRetry)
          .toHaveAttribute("aria-disabled", retry === "manual" ? "true" : false);
        yield* play.expect(catalogRetry).toBeFocused();
        yield* play.expect(catalogError).toExist();
        yield* retry === "manual"
          ? play.expect(requested).toExist()
          : play.expect(requested).toBeAbsent();
        yield* play.expect(Locator.inside(alert, Locator.text("Loading rewards…"))).toBeAbsent();
        yield* Deferred.succeed(catalogReady, undefined);
        yield* play.expect(catalogRetry).toBeAbsent();
        yield* play.expect(browse).toBeFocused();

        yield* play.focus(accountRetry);
        readAccount = Deferred.await(accountReady).pipe(Effect.as(progressAccount));
        yield* retry === "manual" ? play.click(accountRetry) : automatic;
        yield* play
          .expect(accountRetry)
          .toHaveAttribute("aria-disabled", retry === "manual" ? "true" : false);
        yield* play.expect(accountRetry).toBeFocused();
        yield* play.expect(accountError).toExist();
        yield* retry === "manual"
          ? play.expect(requested).toExist()
          : play.expect(requested).toBeAbsent();
        yield* Deferred.succeed(accountReady, undefined);
        yield* play.expect(accountRetry).toBeAbsent();
        yield* play.expect(heading).toBeFocused();
      }).pipe(
        Effect.provide(
          rewardsProgressReads(
            () => readAccount,
            Stream.fromQueue(changes),
            () => readCatalog,
          ),
        ),
      );
    }).pipe(Effect.provide(TestHost.layer())),
);
