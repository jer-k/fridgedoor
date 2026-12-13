import { ListMembers } from "#queries/list-members";
import { GetTaskRoutine } from "#queries/task-board";
import { expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  RefreshRoutine,
  TaskRoutineMessage,
  TaskRoutineNoDeps,
  WriteRoutineStep,
} from "../../src/tasks/task-routine.ts";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import { boardFake, boardProps, chores, day, household } from "./board-fixtures.ts";

it.effect("keeps the chosen person at midnight and drops clicks from an older routine", () => {
  const nextDay = "2026-12-02";
  const midnight = Date.parse(`${nextDay}T00:00:00Z`);
  const props = { now: midnight - 1, timeZone: "UTC", disabled: false };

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

  const layers = Layer.mergeAll(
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
    WriteRoutineStep.toLayer(({ day, memberId, observed }) =>
      Effect.sync(() => {
        writes.push({ day, memberId, observed });

        return TaskRoutineMessage.FinishedWrite({ day, memberId, issue: null });
      }),
    ),
    TestHost.layer(),
  );

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskRoutineNoDeps, props);
    const mark = HtmlLocator.role("button", { name: "Mark Brush teeth done" });

    const renderedClick = {
      memberId: "ada",
      day,
      occurrenceId: step.id,
      status: "done",
      finishedAt: null,
      observed,
    } as const;

    yield* play.click(HtmlLocator.role("button", { name: "My routine" }));
    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.expect(mark).toExist();
    yield* play.expect(Locator.text("Pack school bag", { exact: true })).toExist();
    yield* play.expect(Locator.text("0 of 2 finished", { exact: true })).toExist();

    play.root.setProps({ ...props, now: midnight });
    yield* play.expect(Locator.text("Dec 2")).toExist();
    yield* TestHost.settle;
    yield* play.expect(mark).toExist();
    play.root.send(TaskRoutineMessage.ClickedStepAction(renderedClick));
    play.root.send(
      TaskRoutineMessage.ClickedStepAction({ ...renderedClick, day: nextDay, memberId: "max" }),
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

    yield* play.click(mark);
    yield* TestHost.settle;
    expect(writes).toEqual([{ day: nextDay, memberId: "ada", observed }]);
  }).pipe(Effect.provide(layers));
});

it.effect("opens the opt-in dialog through TaskBoardNoDeps with synthetic services", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...boardProps, showRoutine: true });

    yield* play.click(HtmlLocator.role("button", { name: "My routine" }));
    yield* play.expect(HtmlLocator.role("dialog", { name: "Today’s routine" })).toExist();
    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.expect(Locator.text("You have no personal steps today.")).toExist();
  }).pipe(Effect.provide(Layer.merge(boardFake(chores), TestHost.layer()))),
);
