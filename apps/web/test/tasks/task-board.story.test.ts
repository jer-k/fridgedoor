import { Component } from "@effect/ui";
import { Story } from "@effect/ui/testing";
import { expect, it } from "@effect/vitest";
import { Effect } from "effect";
import {
  RefreshBoard,
  TaskBoardEvents,
  TaskBoardMessage,
  TaskBoardNoDeps,
} from "../../src/tasks/task-board.ts";
import { boardProps, initialTime, personView, routinesView } from "./board-fixtures.ts";

it.effect("emits view selection without owning the URL and closes the task menu", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskBoardNoDeps, { ...boardProps, viewId: "by-person" });
    story
      .loaded("members", [])
      .loaded("views", [])
      .loaded("tasks", [])
      .send(TaskBoardMessage.RequestedOpenTaskMenu({ menuId: "teeth" }))
      .send(TaskBoardMessage.SelectedViewTabs({ viewId: "by-time-of-day" }))
      .emitted(TaskBoardEvents.RequestedView({ viewId: "by-time-of-day" }));
    expect(story.model.openMenu).toBeNull();
  }),
);

it.effect("refreshes all board data on a server signal and occurrences on a clock wake", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskBoardNoDeps, boardProps);
    story
      .loaded("members", [])
      .loaded("views", [])
      .loaded("tasks", [])
      .send(TaskBoardMessage.ReceivedChange())
      .expectExact(RefreshBoard.make({ all: true }))
      .resolve(RefreshBoard, Component.noop)
      .send(TaskBoardMessage.ReadBoardClock({ now: initialTime + 1000 }))
      .expectExact(RefreshBoard.make({ all: false }))
      .resolve(RefreshBoard, Component.noop);
    expect(story.model.now).toBe(initialTime + 1000);
  }),
);

it.effect("selects a newly created view", () =>
  Effect.gen(function* () {
    const story = yield* Story.make(TaskBoardNoDeps, { ...boardProps, viewId: personView.id });
    story
      .loaded("members", [])
      .loaded("tasks", [])
      .loaded("views", [personView, routinesView])
      .loaded("occurrences", [])
      .send(TaskBoardMessage.CreatedTaskViewEditor({ viewId: routinesView.id }))
      .emitted(TaskBoardEvents.RequestedView({ viewId: routinesView.id }));
  }),
);
