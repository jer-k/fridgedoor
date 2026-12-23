import { ListMembers } from "#queries/list-members";
import { GetMemberRewards } from "#queries/rewards";
import { BoardReadFailed, GetTaskRoutine } from "#queries/task-board";
import type { MemberRewards } from "@fridgedoor/domain/rewards";
import { expect, it } from "@effect/vitest";
import { Deferred, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  RefreshRoutine,
  TaskRoutineMessage,
  TaskRoutineNoDeps,
  WriteRoutineStep,
} from "../../src/tasks/task-routine.ts";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import {
  longReward,
  progressAccount,
  reachedAccount,
  rewardsProgressReads,
} from "../rewards/rewards-progress.cases.ts";
import {
  boardFake,
  boardRewards,
  boardProps,
  chores,
  day,
  exampleOccurrence,
  household,
} from "./board-fixtures.ts";
import { streakReads, streakSnapshot } from "./task-streaks.cases.ts";

it.effect("keeps the chosen person at midnight and drops clicks from an older routine", () => {
  const nextDay = "2026-12-02";
  const midnight = Date.parse(`${nextDay}T00:00:00Z`);
  const props = { now: midnight - 1, timeZone: "UTC" };

  const step = {
    id: "teeth",
    taskId: "teeth",
    occurrenceKey: "once",
    title: "Brush teeth",
    partOfDay: "morning",
    due: null,
    dueInstant: null,
    taskVersion: "teeth-revision",
  } as const;

  const observed = {
    taskVersion: step.taskVersion,
    slotVersion: "pending-revision",
    actorVersion: "1",
  };

  const writes: Array<
    Pick<Parameters<typeof WriteRoutineStep.make>[0], "memberId" | "day" | "observed">
  > = [];

  let serverDay: string = day;
  let beforeRewardsRead = Effect.void;

  const layers = Layer.mergeAll(
    rewardsProgressReads(() => beforeRewardsRead.pipe(Effect.as(progressAccount))),
    streakReads((query) => {
      const snapshot = streakSnapshot({ ...query, day: serverDay }, household);

      return Effect.succeed({
        ...snapshot,
        streaks: snapshot.streaks.map((streak) => ({
          ...streak,
          todayQualified: serverDay === day,
        })),
      });
    }),
    ListMembers.toLayer(() => Effect.succeed(household)),
    GetTaskRoutine.toLayer((query) => {
      const slot = {
        memberId: query.memberId,
        status: "pending",
        at: null,
        completedBy: null,
        slotVersion: observed.slotVersion,
      } as const;

      const current = { occurrence: { ...step, day: query.day }, slot };

      const next = {
        occurrence: { ...step, id: "bag", taskId: "bag", title: "Pack school bag", day: query.day },
        slot,
      };

      return Effect.succeed({
        ...query,
        steps: [current, next],
        current,
        next,
        progress: { finished: 0, total: 2 },
      });
    }),
    RefreshRoutine.layer,
    WriteRoutineStep.toLayer(({ day, memberId, observed, timeZone }) =>
      Effect.sync(() => {
        writes.push({ day, memberId, observed });

        return TaskRoutineMessage.FinishedWrite({ day, memberId, timeZone, issue: null });
      }),
    ),
    TestHost.layer(),
  );

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskRoutineNoDeps, props);
    const mark = HtmlLocator.role("button", { name: "Mark done: Brush teeth" });

    const renderedClick = {
      memberId: "ada",
      day,
      timeZone: props.timeZone,
      occurrenceId: step.id,
      status: "done",
      finishedAt: null,
      observed,
    } as const;

    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.expect(mark).toExist();
    yield* play.expect(Locator.text("Pack school bag", { exact: true })).toExist();
    yield* play
      .expect(Locator.and(HtmlLocator.role("status"), Locator.text("0 of 2 finished")))
      .toExist();
    yield* play.expect(Locator.text("3 days", { exact: true })).toExist();
    yield* play.expect(Locator.text("Qualified", { exact: true })).toExist();

    play.root.setProps({ ...props, now: midnight });
    yield* TestHost.settle;
    yield* play.expect(mark).toExist();
    yield* play.expect(Locator.text("Waiting for the board and server dates to match…")).toExist();
    yield* play.expect(Locator.text("Qualified", { exact: true })).toBeAbsent();
    serverDay = nextDay;
    yield* TestClock.adjust("30 seconds");
    yield* play.expect(Locator.text("3 days", { exact: true })).toExist();
    yield* play.expect(Locator.text("Not yet", { exact: true })).toExist();
    yield* play.expect(Locator.text("Qualified", { exact: true })).toBeAbsent();
    play.root.send(TaskRoutineMessage.ClickedStepAction(renderedClick));
    play.root.send(
      TaskRoutineMessage.ClickedStepAction({ ...renderedClick, day: nextDay, memberId: "max" }),
    );
    play.root.send(
      TaskRoutineMessage.ClickedStepAction({ ...renderedClick, day: nextDay, timeZone: "Etc/UTC" }),
    );

    for (const revision of ["taskVersion", "slotVersion", "actorVersion"] as const) {
      play.root.send(
        TaskRoutineMessage.ClickedStepAction({
          ...renderedClick,
          day: nextDay,
          observed: { ...observed, [revision]: "older" },
        }),
      );
    }

    yield* TestHost.settle;
    expect(writes).toEqual([]);

    const rewardsReady = yield* Deferred.make<void>();

    yield* play.expect(Locator.text("2 stars available")).toExist();
    beforeRewardsRead = Deferred.await(rewardsReady);
    yield* play.click(mark);
    yield* TestHost.settle;
    expect(writes).toEqual([{ day: nextDay, memberId: "ada", observed }]);
    yield* play.expect(Locator.text("Checking your stars…")).toExist();
    yield* play.expect(Locator.text("Saving your step…")).toBeAbsent();
    yield* Deferred.succeed(rewardsReady, undefined);
  }).pipe(Effect.provide(layers));
});

it.effect("keeps a rejected zone visible when the clock changes and the new routine is empty", () =>
  Effect.gen(function* () {
    const write = yield* Deferred.make<never, "time-zone-changed">();
    const nextDay = "2026-12-02";
    const midnight = Date.parse(`${nextDay}T00:00:00Z`);
    const props = { now: midnight - 1, timeZone: "UTC" };
    const mark = HtmlLocator.role("button", { name: "Mark done: Brush teeth" });
    const changePerson = HtmlLocator.role("button", { name: "Change person" });
    const alert = HtmlLocator.role("alert");
    const empty = Locator.text("You have no personal steps today.");
    let writes = 0;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskRoutineNoDeps, props);
      yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
      yield* play.click(mark);
      yield* play.expect(changePerson).toHaveAttribute("aria-disabled", "true");

      play.root.setProps({ ...props, now: midnight });
      yield* play.expect(mark).toHaveAttribute("aria-disabled", "true");
      yield* Deferred.fail(write, "time-zone-changed");
      yield* play.expect(alert).toHaveText(/household time zone changed/);
      yield* play.click(mark);
      yield* play.expectIgnored();
      expect(writes).toBe(1);

      play.root.setProps({ ...props, now: null, timeZone: "America/New_York" });
      yield* play.expect(alert).toExist();
      play.root.setProps({ ...props, now: midnight, timeZone: "America/New_York" });
      yield* play.expect(empty).toExist();
      yield* play.expect(alert).toHaveText(/household time zone changed/);
      yield* play.click(HtmlLocator.role("button", { name: "Dismiss" }));
      yield* play.expect(Locator.text("The household time zone changed.")).toBeAbsent();
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          boardRewards,
          streakReads((query) => Effect.succeed(streakSnapshot(query, household))),
          ListMembers.toLayer(() => Effect.succeed(household)),
          GetTaskRoutine.toLayer((query) => {
            const occurrence = exampleOccurrence("Brush teeth", { day: query.day });

            const step = {
              occurrence,
              slot: {
                memberId: query.memberId,
                status: "pending",
                at: null,
                completedBy: null,
                slotVersion: "slot-revision",
              },
            } as const;

            const current = query.timeZone === "UTC" ? step : null;

            return Effect.succeed({
              ...query,
              steps: current === null ? [] : [current],
              current,
              next: null,
              progress: { finished: 0, total: current === null ? 0 : 1 },
            });
          }),
          RefreshRoutine.layer,
          WriteRoutineStep.toLayer(() =>
            Effect.sync(() => writes++).pipe(Effect.andThen(Deferred.await(write))),
          ),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

/** Shows one current and one finished step, then answers each later routine read with `later`. */
const openSteps = (later: () => Effect.Effect<void, BoardReadFailed>) => {
  let reads = 0;

  const step = (title: string, status: "pending" | "done") => ({
    occurrence: exampleOccurrence(title, { day }),
    slot: { memberId: "ada", status, at: null, completedBy: null, slotVersion: status },
  });

  const current = step("Brush teeth", "pending");

  const layers = Layer.mergeAll(
    boardRewards,
    streakReads((query) => Effect.succeed(streakSnapshot(query, household))),
    ListMembers.toLayer(() => Effect.succeed(household)),
    GetTaskRoutine.toLayer((query) =>
      Effect.suspend(() => (reads++ === 0 ? Effect.void : later())).pipe(
        Effect.as({
          ...query,
          steps: [step("Get dressed", "done"), current],
          current,
          next: null,
          progress: { finished: 1, total: 2 },
        }),
      ),
    ),
    RefreshRoutine.layer,
    WriteRoutineStep.toLayer(() => Effect.never),
    TestHost.layer(),
  );

  return { layers, reads: () => reads };
};

const openRoutine = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(TaskRoutineNoDeps, {
    now: Date.parse(`${day}T12:00:00Z`),
    timeZone: "UTC",
  });

  yield* play.click(HtmlLocator.role("button", { name: "Ada" }));

  const mark = HtmlLocator.role("button", { name: "Mark done: Brush teeth" });
  const undo = HtmlLocator.role("button", { name: "Undo Get dressed (Anytime)" });

  yield* play.expect(mark).toHaveAttribute("aria-disabled", false);
  yield* play.expect(undo).toHaveAttribute("aria-disabled", false);

  return { play, mark, undo };
});

it.effect("disables the steps left on screen by a failed read, also while it retries", () => {
  let retrying = false;

  const routine = openSteps(() =>
    retrying ? Effect.never : Effect.fail(new BoardReadFailed({ unreachable: true })),
  );

  return Effect.gen(function* () {
    const { play, mark, undo } = yield* openRoutine;

    play.root.send(TaskRoutineMessage.RequestedRefresh());
    yield* play.expect(mark).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(undo).toHaveAttribute("aria-disabled", "true");

    const failedReads = routine.reads();

    retrying = true;
    yield* TestClock.adjust("5 seconds");
    expect(routine.reads()).toBe(failedReads + 1);
    yield* play.expect(mark).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(undo).toHaveAttribute("aria-disabled", "true");
  }).pipe(Effect.provide(routine.layers));
});

it.effect("disables the steps during a plain refresh, which ignores presses", () => {
  const routine = openSteps(() => Effect.never);

  return Effect.gen(function* () {
    const { play, mark, undo } = yield* openRoutine;

    play.root.send(TaskRoutineMessage.RequestedRefresh());
    yield* TestHost.settle;
    expect(routine.reads()).toBe(2);
    yield* play.expect(mark).toHaveAttribute("aria-disabled", "true");
    yield* play.expect(undo).toHaveAttribute("aria-disabled", "true");
  }).pipe(Effect.provide(routine.layers));
});

it.effect("opens the routine tab through TaskBoardNoDeps with synthetic services", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...boardProps, density: "wall" });
    const idleBlocker = Locator.attr("data-prevent-idle");

    yield* play.click(HtmlLocator.role("tab", { name: "My routine" }));
    yield* play.expect(HtmlLocator.role("tabpanel", { name: "My routine" })).toExist();
    yield* play.expect(HtmlLocator.role("heading", { name: "Whose routine?" })).toExist();
    yield* play.expect(idleBlocker).toBeAbsent();
    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.expect(Locator.text("You have no personal steps today.")).toExist();
    yield* play.expect(Locator.text("2 stars available")).toExist();
    yield* play.expect(idleBlocker).toBeAbsent();
    yield* play.click(HtmlLocator.role("button", { name: "Browse rewards" }));
    yield* play
      .expect(Locator.inside(HtmlLocator.role("list"), Locator.text(longReward.name)))
      .toExist();

    yield* play.click(HtmlLocator.role("button", { name: "Change person" }));
    yield* play.click(HtmlLocator.role("button", { name: "Max" }));
    yield* play.expect(Locator.text(longReward.name)).toBeAbsent();
    yield* play.expect(Locator.text("You don’t have a reward goal yet.")).toExist();
  }).pipe(Effect.provide(Layer.merge(boardFake(chores), TestHost.layer()))),
);

it.effect("reopens a routine with its goal already reached without celebrating", () =>
  Effect.gen(function* () {
    const latest = yield* Deferred.make<MemberRewards>();

    let readAccount: Effect.Effect<MemberRewards> = Effect.succeed({
      ...progressAccount,
      balance: { ...progressAccount.balance, earned: 6, available: 4 },
      goal: { reward: longReward, starsToGo: 1 },
    });

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
      const routine = HtmlLocator.role("tab", { name: "My routine" });
      const ada = HtmlLocator.role("button", { name: "Ada" });
      const rewards = HtmlLocator.role("region", { name: "Rewards progress" });
      const starsToGo = Locator.text("1 star to go");
      const announcement = Locator.inside(rewards, HtmlLocator.role("status"));

      yield* play.click(routine);
      yield* play.click(ada);
      yield* play.expect(starsToGo).toExist();
      yield* play.click(HtmlLocator.role("tab", { name: "Board" }));
      yield* play.expect(rewards).toBeAbsent();

      readAccount = Deferred.await(latest);
      yield* play.click(routine);
      yield* play.click(ada);
      yield* play.expect(Locator.text("Checking your stars…")).toExist();
      yield* Deferred.succeed(latest, reachedAccount);

      yield* play.expect(Locator.text("Goal reached!")).toExist();
      yield* play.expect(Locator.attr("data-celebrating")).toBeAbsent();
      yield* play.expect(announcement).toHaveText("");
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          boardFake(chores),
          GetMemberRewards.toLayer(() => readAccount),
          TestHost.layer(),
        ),
      ),
    );
  }),
);
