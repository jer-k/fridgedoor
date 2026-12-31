import { BoardReadFailed } from "#tasks/queries/board-read-failed";
import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { TaskBoardNoDeps } from "#tasks/components/task-board";
import { TaskStreakAudience, TaskStreaksNoDeps } from "#tasks/components/task-streaks";
import {
  boardFake,
  boardProps,
  chores,
  household,
  initialTime,
  savedViews,
} from "./board-fixtures.ts";
import { streakReads, streakSnapshot, TaskStreakCases } from "./task-streaks.cases.ts";

it.effect("keeps the error and retry focus through automatic attempts and a manual retry", () =>
  Effect.gen(function* () {
    const recovered = yield* Deferred.make<void>();
    let attempts = 0;
    let failing = true;

    const layer = streakReads((query) =>
      Effect.suspend(() => {
        attempts++;

        return failing
          ? Effect.sleep("1 second").pipe(Effect.andThen(Effect.fail(new BoardReadFailed())))
          : Deferred.await(recovered).pipe(Effect.as(streakSnapshot(query)));
      }),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskStreaksNoDeps, TaskStreakCases.defaults.props);
      const retry = HtmlLocator.role("button", { name: "Try again to load chore streaks" });
      const heading = HtmlLocator.role("heading", { name: "Chore streak" });
      const error = Locator.text("Couldn’t load chore streaks.", { exact: true });
      const loading = Locator.text("Loading chore streaks…", { exact: true });
      const manual = Locator.text("Retrying chore streaks…", { exact: true });

      yield* TestClock.adjust("1 second");
      yield* play.expect(error).toExist();
      yield* play.focus(retry);

      for (const attempt of [2, 3]) {
        yield* TestClock.adjust("5 seconds");
        expect(attempts).toBe(attempt);
        yield* play.expect(error).toExist();
        yield* play.expect(loading).toBeAbsent();
        yield* play.expect(manual).toBeAbsent();
        yield* play.expect(retry).toHaveAttribute("aria-disabled", false);
        yield* play.expect(retry).toBeFocused();
        yield* TestClock.adjust("1 second");
      }

      failing = false;
      yield* play.click(retry);
      yield* play.expect(manual).toExist();
      yield* play.expect(retry).toBeFocused();
      yield* Deferred.succeed(recovered, undefined);
      yield* play.expect(Locator.text("Qualified", { exact: true })).toExist();
      yield* play.expect(heading).toBeFocused();
      yield* play.expect(manual).toBeAbsent();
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
      });

      const streaksTab = HtmlLocator.role("tab", { name: "Streaks" });
      const qualified = Locator.text("Qualified", { exact: true });

      yield* play.focus(streaksTab);
      yield* play.click(streaksTab);
      yield* play.expect(qualified).toExist();
      yield* play.expect(Locator.text("3 days", { exact: true })).toExist();
      undone = true;
      yield* Queue.offer(changes, "changed");
      yield* play.expect(Locator.text("2 days", { exact: true })).toExist();
      yield* play.expect(qualified).toBeAbsent();
      yield* play.expect(streaksTab).toBeFocused();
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

it.effect("does not recover an evicted member’s old counts on a failed revisit", () =>
  Effect.gen(function* () {
    let outage = false;

    const layer = streakReads((query) =>
      outage
        ? Effect.fail(new BoardReadFailed({ unreachable: true }))
        : Effect.succeed(streakSnapshot(query)),
    );

    const original = {
      day: "2026-12-01",
      timeZone: "UTC",
      target: TaskStreakAudience.Personal({ memberId: "ada", version: "1" }),
    };

    const qualified = Locator.text("Qualified", { exact: true });
    const error = Locator.text("Couldn’t load chore streaks.", { exact: true });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskStreaksNoDeps, original);

      yield* play.expect(qualified).toExist();
      outage = true;
      play.root.setProps({
        ...original,
        target: TaskStreakAudience.Personal({ memberId: "max", version: "1" }),
      });
      yield* play.expect(error).toExist();
      yield* play.expect(qualified).toBeAbsent();
      yield* TestClock.adjust(0);
      play.root.setProps(original);
      yield* play.expect(error).toExist();
      yield* play.expect(qualified).toBeAbsent();
    }).pipe(Effect.provide(layer));
  }).pipe(Effect.provide(TestHost.layer())),
);
