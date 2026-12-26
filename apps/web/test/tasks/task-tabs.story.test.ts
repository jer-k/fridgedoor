import { it, expect } from "@effect/vitest";
import { Effect } from "effect";
import { Component } from "effect/ui";
import { HtmlCommand } from "effect/ui/html";
import { Story } from "effect/ui/testing";
import { TaskBoardMessage, TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import {
  RefreshRoutine,
  TaskRoutineEvents,
  TaskRoutineMessage,
  TaskRoutineNoDeps,
} from "../../src/tasks/task-routine.ts";
import { boardProps, household } from "./board-fixtures.ts";

const routineWaiting = Effect.gen(function* () {
  const story = yield* Story.make(TaskBoardNoDeps, boardProps);

  story
    .loaded("members", [])
    .loaded("views", [])
    .loaded("tasks", [])
    .send(TaskBoardMessage.SelectedTaskTab({ tab: "routine" }))
    .send(TaskBoardMessage.ChangedRoutinePending({ pending: true, saved: false }))
    .send(TaskBoardMessage.SelectedTaskTab({ tab: "streaks" }));
  expect(story.model).toMatchObject({ tab: "routine", requestedTab: "streaks" });

  return story;
});

const landed = TaskBoardMessage.ChangedRoutinePending({ pending: false, saved: true });

it.effect("forgets a pressed tab when the open tab is pressed", () =>
  Effect.gen(function* () {
    const story = yield* routineWaiting;
    story.send(TaskBoardMessage.PressedOpenTab()).send(landed);
    expect(story.model).toMatchObject({ tab: "routine", requestedTab: null });
  }),
);

it.effect("never follows a pressed tab after a later save", () =>
  Effect.gen(function* () {
    const story = yield* routineWaiting;
    story
      .send(TaskBoardMessage.ChangedRoutinePending({ pending: false, saved: false }))
      .send(TaskBoardMessage.ChangedRoutinePending({ pending: true, saved: false }))
      .send(landed);
    expect(story.model.tab).toBe("routine");
  }),
);

it.effect("forgets a pressed tab when the routine drops the request", () =>
  Effect.gen(function* () {
    const story = yield* routineWaiting;
    story.send(TaskBoardMessage.SupersededTabRequest()).send(landed);
    expect(story.model.tab).toBe("routine");
  }),
);

it.effect("tells the board to forget a pressed tab when the person is removed", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskRoutineNoDeps, {
      now: boardProps.initialTime,
      timeZone: boardProps.timeZone,
    });

    story
      .resolve(RefreshRoutine, Component.noop)
      .loaded("members", household)
      .send(TaskRoutineMessage.PickedMember({ memberId: "ada" }))
      .resolve(HtmlCommand.Focus, { found: true })
      .keepPending("routine")
      .send(TaskRoutineMessage.LoadedMembers({ ids: [] }))
      .emitted(TaskRoutineEvents.SupersededTabRequest());
    expect(story.model.memberId).toBeNull();
  }),
);
