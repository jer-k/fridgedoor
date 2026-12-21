import { BoardReadFailed } from "#queries/task-board";
import { it } from "@effect/vitest";
import { Deferred, Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import { TaskStreakAudience, TaskStreaksNoDeps } from "../../src/tasks/task-streaks.ts";
import {
  boardFake,
  boardProps,
  chores,
  household,
  initialTime,
  savedViews,
} from "./board-fixtures.ts";
import { streakReads, streakSnapshot, TaskStreakCases } from "./task-streaks.cases.ts";

it.effect("keeps retry focused while loading and focuses the recovered streak heading", () =>
  Effect.gen(function* () {
    const recovered = yield* Deferred.make<void>();
    let failed = true;

    const layer = streakReads((query) =>
      failed
        ? Effect.fail(new BoardReadFailed())
        : Deferred.await(recovered).pipe(Effect.as(streakSnapshot(query))),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskStreaksNoDeps, TaskStreakCases.defaults.props);
      const retry = HtmlLocator.role("button", { name: "Retry streaks" });
      const heading = HtmlLocator.role("heading", { name: "Chore streak" });

      yield* play.expect(HtmlLocator.role("status")).toHaveText("Couldn’t load chore streaks.");
      yield* play.focus(retry);
      failed = false;
      yield* play.click(retry);
      yield* play.expect(retry).toHaveAttribute("aria-disabled", "true");
      yield* play.expect(retry).toBeFocused();
      yield* Deferred.succeed(recovered, undefined);
      yield* play.expect(Locator.text("Qualified", { exact: true })).toExist();
      yield* play.expect(heading).toBeFocused();
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("refreshes the open household streaks after a peer undo without moving focus", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(initialTime);

    const changes = yield* Queue.unbounded<"changed">();
    let undone = false;

    const reads = streakReads((query) =>
      Effect.sync(() => {
        const snapshot = streakSnapshot(query, household);

        return undone
          ? {
              ...snapshot,
              streaks: snapshot.streaks.map((streak) =>
                streak.memberId === "ada"
                  ? { ...streak, current: 2, todayQualified: false }
                  : streak,
              ),
            }
          : snapshot;
      }),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, {
        ...boardProps,
        live: true,
        showStreaks: true,
      });

      const disclosure = HtmlLocator.role("button", { name: "Household streaks" });
      const qualified = Locator.text("Qualified", { exact: true });

      yield* play.focus(disclosure);
      yield* play.click(disclosure);
      yield* play.expect(qualified).toExist();
      yield* play.expect(Locator.text("3 days", { exact: true })).toExist();
      undone = true;
      yield* Queue.offer(changes, "changed");
      yield* play.expect(Locator.text("2 days", { exact: true })).toExist();
      yield* play.expect(qualified).toBeAbsent();
      yield* play.expect(disclosure).toBeFocused();
    }).pipe(
      Effect.provide(
        Layer.merge(boardFake(chores, household, savedViews, Stream.fromQueue(changes)), reads),
      ),
    );
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("drops the previous person's counts while a reused ID is loading", () =>
  Effect.gen(function* () {
    const ready = yield* Deferred.make<void>();
    let replaced = false;

    const layer = streakReads((query) =>
      replaced
        ? Deferred.await(ready).pipe(
            Effect.as({
              today: query.day,
              streaks: [{ memberId: "ada", current: 0, best: 0, todayQualified: false }],
            }),
          )
        : Effect.succeed(streakSnapshot(query)),
    );

    yield* Effect.gen(function* () {
      const props = {
        day: "2026-12-01",
        timeZone: "UTC",
        target: TaskStreakAudience.Personal({ memberId: "ada", version: "1" }),
      };

      const play = yield* HtmlPlay.make(TaskStreaksNoDeps, props);
      const qualified = Locator.text("Qualified", { exact: true });
      yield* play.expect(qualified).toExist();
      replaced = true;
      play.root.setProps({
        ...props,
        target: TaskStreakAudience.Personal({ memberId: "ada", version: "2" }),
      });
      yield* play.expect(Locator.text("Loading chore streaks…")).toExist();
      yield* play.expect(qualified).toBeAbsent();
      yield* Deferred.succeed(ready, undefined);
      yield* play.expect(Locator.text("Not yet", { exact: true })).toExist();
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(TestHost.layer())),
);
