import { ListMembers } from "#queries/list-members";
import { ListTaskOccurrences, ListTasks } from "#queries/task-board";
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
import { day, definitions, exampleOccurrence, household } from "./board-fixtures.ts";

it.effect("keeps the chosen person at midnight and drops clicks from the old day or person", () => {
  const nextDay = "2026-12-02";
  const midnight = Date.parse(`${nextDay}T00:00:00Z`);
  const props = { now: midnight - 1, timeZone: "UTC", disabled: false };

  const step = exampleOccurrence("teeth", {
    title: "Brush teeth",
    partOfDay: "morning",
    completion: "each",
    assignees: ["ada", "max"],
    slots: ["ada", "max"].map((memberId) => ({
      memberId,
      status: "pending",
      at: null,
      completedBy: null,
    })),
  });

  const writes: Array<{ readonly memberId: string; readonly day: string }> = [];

  const layers = Layer.mergeAll(
    ListMembers.toLayer(() => Effect.succeed(household)),
    ListTasks.toLayer(() => Effect.succeed(definitions([step]))),
    ListTaskOccurrences.toLayer(({ from }) =>
      Effect.succeed([{ ...step, day: from.startsWith(day) ? day : nextDay }]),
    ),
    RefreshRoutine.layer,
    WriteRoutineStep.toLayer(({ day, memberId }) =>
      Effect.sync(() => {
        writes.push({ day, memberId });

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
    } as const;

    yield* play.click(HtmlLocator.role("button", { name: "My routine" }));
    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.expect(mark).toExist();

    play.root.setProps({ ...props, now: midnight });
    yield* play.expect(Locator.text("Dec 2")).toExist();
    yield* play.expect(mark).toExist();
    play.root.send(TaskRoutineMessage.ClickedStepAction(renderedClick));
    play.root.send(
      TaskRoutineMessage.ClickedStepAction({ ...renderedClick, day: nextDay, memberId: "max" }),
    );
    yield* TestHost.settle;
    expect(writes).toEqual([]);

    yield* play.click(mark);
    yield* TestHost.settle;
    expect(writes).toEqual([{ day: nextDay, memberId: "ada" }]);
  }).pipe(Effect.provide(layers));
});
