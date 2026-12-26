import { BoardReadFailed } from "#queries/task-board";
import { DragArea, DragAreaEvents } from "@fridgedoor/components/dnd";
import { AfterCompletionSchedule } from "@fridgedoor/domain/tasks";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Menu, MenuEvents } from "effect/ui/kit";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import {
  RefreshBoard,
  ReturnEditorFocus,
  TaskBoardNoDeps,
  WriteCompletion,
  WriteTaskOrder,
} from "../../src/tasks/task-board.ts";
import { TrackMenuRoot } from "../../src/components/ui/menu.ts";
import { RevealTab } from "../../src/components/ui/tabs.ts";
import { TrackOpenTabPress } from "../../src/tasks/open-tab-press.ts";
import { TrackTaskMenuTouch } from "../../src/tasks/task-menu-touch.ts";
import {
  boardProps,
  chores,
  day,
  definitions,
  exampleOccurrence,
  household,
  personView,
  routinesView,
  savedViews,
  sharedDone,
  withTaskRevisions,
} from "./board-fixtures.ts";

const pending = exampleOccurrence("Wash dishes");

const finished = {
  ...pending,
  slots: [{ memberId: null, status: "done" as const, at: null, completedBy: null }],
};

const button = (name: string) => HtmlLocator.role("button", { name });

const mark = button("Mark Wash dishes done");

const undo = button("Undo Wash dishes");

const menu = HtmlLocator.role("button", { name: "Actions for Wash dishes", expanded: true });

const alert = HtmlLocator.role("alert");

const key = JSON.stringify(["unassigned", JSON.stringify([pending.id, null])]);

const scene = (occurrence: Parameters<typeof withTaskRevisions>[0], viewId?: string) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TaskBoardNoDeps, { ...boardProps, viewId });

    return scene
      .expectMount(TrackTaskMenuTouch({}))
      .expectMount(TrackMenuRoot())
      .expectMount(TrackOpenTabPress({}))
      .expectMount(RevealTab({}))
      .expectMount(ReturnEditorFocus({ open: false, targetId: null }))
      .loaded("members", household)
      .loaded("tasks", definitions([occurrence]))
      .loaded("views", savedViews)
      .loaded("occurrences", [withTaskRevisions(occurrence)]);
  });

it.effect("credits Max for a shared completion in each assignee’s column", () =>
  Effect.gen(function* () {
    const board = yield* scene(sharedDone);
    board
      .expect(button("Undo Set the table for Ada"))
      .toExist()
      .expect(Locator.text("Done by Max", { exact: true }))
      .toHaveCount(3);
  }),
);

it.effect("shows the assignees and completion credit beside a shared list toggle", () =>
  Effect.gen(function* () {
    const board = yield* scene(sharedDone, routinesView.id);
    board
      .expect(button("Undo Set the table"))
      .toHaveCount(1)
      .expect(Locator.text("Done by Max", { exact: true }))
      .toHaveCount(1)
      .expect(Locator.attr("data-part", "task-member-chip"))
      .toHaveCount(3);
  }),
);

it.effect("shows and names the day of each occurrence in a weekly member column", () =>
  Effect.gen(function* () {
    const today = exampleOccurrence("cat-today", {
      taskId: "cat",
      title: "Feed cat",
      assignees: ["rosa"],
      occurrenceKey: "2026-12-01",
    });

    const tomorrow = {
      ...today,
      id: "cat-tomorrow",
      day: "2026-12-02",
      occurrenceKey: "2026-12-02",
    };

    const board = yield* HtmlScene.make(TaskBoardNoDeps, boardProps);
    board
      .expectMount(TrackTaskMenuTouch({}))
      .expectMount(TrackMenuRoot())
      .expectMount(TrackOpenTabPress({}))
      .expectMount(RevealTab({}))
      .expectMount(ReturnEditorFocus({ open: false, targetId: null }))
      .loaded("members", household)
      .loaded("tasks", definitions([today]))
      .loaded("views", [{ ...personView, range: "week" }])
      .loaded("occurrences", [today, tomorrow])
      .expect(Locator.text("Today", { exact: true }))
      .toExist()
      .expect(Locator.text("Wed, Dec 2", { exact: true }))
      .toExist()
      .expect(button("Mark Feed cat done for Rosa today"))
      .toExist()
      .expect(button("Mark Feed cat done for Rosa on Wed, Dec 2"))
      .toExist()
      .expect(button("Actions for Feed cat for Rosa today"))
      .toExist()
      .expect(button("Actions for Feed cat for Rosa on Wed, Dec 2"))
      .toExist();
  }),
);

it.effect("shows the original toggle and a dismissible error after a failed write", () =>
  Effect.gen(function* () {
    const board = yield* scene(pending);
    board
      .click(mark)
      .expectExact(WriteCompletion)
      .fail(WriteCompletion, "unavailable")
      .expect(Locator.attr("aria-pressed", "false"))
      .toExist()
      .expect(alert)
      .toHaveText("Couldn’t confirm the change. Check its status before trying again.")
      .click(button("Dismiss error"))
      .expect(alert)
      .toHaveText("")
      .expect(button("Dismiss error"))
      .toBeAbsent();
  }),
);

it.effect("refreshes the board and asks for a fresh choice after a completion conflict", () =>
  Effect.gen(function* () {
    const board = yield* scene(finished);
    board
      .click(undo)
      .expectExact(WriteCompletion)
      .fail(WriteCompletion, "conflict")
      .expectExact(RefreshBoard.make({ all: true }))
      .resolve(RefreshBoard, Component.noop)
      .expect(Locator.attr("aria-pressed", "true"))
      .toExist()
      .expect(alert)
      .toHaveText(
        "The current task state conflicts with this change. Check its status before trying again.",
      );
  }),
);

it.effect("offers skip and unskip through the task menu", () =>
  Effect.gen(function* () {
    const board = yield* scene(pending);
    board
      .childEmit(Menu, key, MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null }))
      .expect(menu)
      .toExist()
      .childEmit(Menu, key, MenuEvents.Picked({ value: "skipped" }))
      .expectExact(WriteCompletion)
      .expect(mark)
      .toBeDisabled()
      .resolve(WriteCompletion, undefined)
      .loaded("occurrences", [
        withTaskRevisions({
          ...pending,
          slots: [{ memberId: null, status: "skipped", at: null, completedBy: null }],
        }),
      ])
      .childEmit(Menu, key, MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null }))
      .expect(HtmlLocator.role("menuitem", { name: "Unskip" }))
      .toExist()
      .childEmit(Menu, key, MenuEvents.Picked({ value: "undo" }))
      .expectExact(WriteCompletion)
      .resolve(WriteCompletion, undefined)
      .loaded("occurrences", [pending])
      .expect(mark)
      .toBeDisabled(false);
  }),
);

it.effect(
  "projects a menu move immediately and restores the original row after a rejected write",
  () =>
    Effect.gen(function* () {
      const board = yield* scene(pending);
      board
        .childEmit(Menu, key, MenuEvents.Picked({ value: "member:ada" }))
        .expectExact(WriteTaskOrder)
        .expect(button("Mark Wash dishes done for Ada"))
        .toExist()
        .fail(WriteTaskOrder, "Couldn’t move this chore. Try again.")
        .expectExact(RefreshBoard.make({ all: true }))
        .resolve(RefreshBoard, Component.noop)
        .expect(mark)
        .toExist()
        .expect(alert)
        .toHaveText("Couldn’t move this chore. Try again.");
    }),
);

const teeth = chores.find(({ id }) => id === "teeth")!;

const teethMenu = JSON.stringify(["member:ada", JSON.stringify([teeth.id, "ada"])]);

const teethIn = (section: string) =>
  Locator.inside(Locator.attr("data-task-section-id", section), button(teeth.title));

for (const action of ["menu", "drop"] as const) {
  it.effect(`moves a chore with personal slots into Up for Grabs via the ${action}`, () =>
    Effect.gen(function* () {
      const board = yield* scene(teeth);

      if (action === "menu") {
        board.childEmit(Menu, teethMenu, MenuEvents.Picked({ value: "unassigned" }));
      } else {
        const item = JSON.stringify({
          viewId: personView.id,
          sectionId: "member:ada",
          rowId: teeth.id,
          version: "1",
        });

        board.childEmit(
          DragArea,
          personView.id,
          DragAreaEvents.Dropped({
            item,
            zone: "unassigned",
            placement: "inside",
          }),
        );
      }

      const unassigned = exampleOccurrence(teeth.id, {
        title: teeth.title,
        partOfDay: teeth.partOfDay,
      });

      board
        .expectExact(WriteTaskOrder)
        .expect(teethIn("unassigned"))
        .toExist()
        .expect(teethIn("member:ada"))
        .toBeAbsent()
        .expect(teethIn("member:max"))
        .toBeAbsent()
        .resolve(WriteTaskOrder, undefined)
        .loaded("tasks", definitions([unassigned]))
        .loaded("occurrences", [withTaskRevisions(unassigned)])
        .expect(teethIn("unassigned"))
        .toExist()
        .expect(Locator.attr("data-part", "task-announcement"))
        .toHaveText("Chore moved.");
    }),
  );
}

it.effect("rejects moving a finished cycle when it would disappear from the destination", () =>
  Effect.gen(function* () {
    const completed = {
      ...teeth,
      occurrenceKey: day,
      slots: teeth.slots.map((slot) => ({
        ...slot,
        status: "done" as const,
        at: `${day}T08:00:00Z`,
      })),
    };

    const board = yield* scene(completed);

    board
      .loaded(
        "tasks",
        definitions([completed]).map((task) => ({
          ...task,
          schedule: AfterCompletionSchedule.make({ start: day, everyDays: 1 }),
        })),
      )
      .childEmit(Menu, teethMenu, MenuEvents.Picked({ value: "unassigned" }))
      .expect(teethIn("member:ada"))
      .toExist()
      .expect(teethIn("unassigned"))
      .toBeAbsent()
      .expect(alert)
      .toHaveText("This chore can’t appear in Up for Grabs in this view.");
  }),
);

it.effect("withholds the move announcement if the refreshed destination is empty", () =>
  Effect.gen(function* () {
    const board = yield* scene(teeth);

    board
      .childEmit(Menu, teethMenu, MenuEvents.Picked({ value: "unassigned" }))
      .expect(teethIn("unassigned"))
      .toExist()
      .resolve(WriteTaskOrder, undefined)
      .loaded("tasks", definitions([teeth]))
      .loaded("occurrences", [])
      .expect(teethIn("unassigned"))
      .toBeAbsent()
      .expect(Locator.attr("data-part", "task-announcement"))
      .toHaveText("")
      .expect(alert)
      .toHaveText("This chore can’t appear in Up for Grabs in this view.");
  }),
);

it.effect("keeps a task visible through a transient read failure and blocks completion", () =>
  Effect.gen(function* () {
    const board = yield* scene(pending);

    board
      .loadFailed("occurrences", new BoardReadFailed({ unreachable: true }))
      .expect(button("Wash dishes"))
      .toExist()
      .expect(mark)
      .toHaveAttribute("aria-disabled", "true")
      .expect(Locator.text("The task board couldn’t load."))
      .toBeAbsent();

    board
      .loadFailed("occurrences", new BoardReadFailed({ permanent: true }))
      .expect(button("Wash dishes"))
      .toBeAbsent()
      .expect(Locator.text("The task board couldn’t load."))
      .toExist();
  }),
);

it.effect("does not substitute a saved board for an unknown requested view during an outage", () =>
  Effect.gen(function* () {
    const board = yield* scene(pending, "unseen");

    board
      .loadFailed("views", new BoardReadFailed({ unreachable: true }))
      .expect(button("Wash dishes"))
      .toBeAbsent()
      .expect(Locator.text("The task board couldn’t load."))
      .toExist();
  }),
);
