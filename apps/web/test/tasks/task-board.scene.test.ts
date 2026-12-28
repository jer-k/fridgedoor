import { BoardReadFailed } from "#queries/task-board";
import { DragArea, DragAreaEvents } from "@fridgedoor/components/dnd";
import { AfterCompletionSchedule } from "@fridgedoor/domain/tasks";
import { Component } from "effect/ui";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Checkbox, CheckboxEvents, Menu, MenuEvents } from "effect/ui/kit";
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
import { HoldTaskTitle } from "../../src/tasks/task-hold.ts";
import { KeepTaskMenuFocus } from "../../src/tasks/task-menu-focus.ts";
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

const checkbox = (name: string) => HtmlLocator.role("checkbox", { name });

const mark = checkbox("Mark Wash dishes done");

const undo = checkbox("Undo Wash dishes");

const menu = HtmlLocator.role("button", { name: "Actions for Wash dishes", expanded: true });

const alert = HtmlLocator.role("alert");

const key = JSON.stringify(["unassigned", JSON.stringify([pending.id, null])]);

const scene = (occurrence: Parameters<typeof withTaskRevisions>[0], viewId?: string) =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(TaskBoardNoDeps, { ...boardProps, viewId });

    scene
      .expectMount(TrackMenuRoot())
      .expectMount(TrackOpenTabPress({}))
      .expectMount(RevealTab({}))
      .expectMount(ReturnEditorFocus({ open: false, targetId: null }))
      .loaded("members", household)
      .loaded("tasks", definitions([occurrence]))
      .loaded("views", savedViews)
      .loaded("occurrences", [withTaskRevisions(occurrence)])
      .expectMount(KeepTaskMenuFocus({}))
      .expectMount(HoldTaskTitle({}));
    expectRowMenus(scene);

    return scene;
  });

type TaskScene = Effect.Success<ReturnType<typeof scene>>;

/** The Board view picker is mounted before the individual row menus. */
function expectRowMenus(board: TaskScene) {
  const rows = Locator.inside(
    Locator.attr("data-part", "task-slot-menu"),
    Locator.className("fd-popup-root"),
  );

  for (const [index] of board.all(rows).entries()) {
    board.expectMount(
      Locator.make(`row menu ${index}`, (root) => rows.all(root).slice(index, index + 1)),
      TrackMenuRoot(),
    );
  }

  return board;
}

function picked(board: TaskScene, name: string) {
  const value = board.get(menuitem(name)).attrs?.["data-menu-item"];

  if (value === undefined) throw new Error(`Missing action ${name}`);

  return MenuEvents.Picked({ value });
}

function pick(board: TaskScene, id: string, name: string) {
  board.childEmit(Menu, id, opened);

  return board.childEmit(Menu, id, picked(board, name));
}

it.effect("credits Max for a shared completion in each assignee’s column", () =>
  Effect.gen(function* () {
    const board = yield* scene(sharedDone);
    board
      .expect(checkbox("Undo Set the table for Ada"))
      .toExist()
      .expect(Locator.text("Done by Max", { exact: true }))
      .toHaveCount(3);
  }),
);

it.effect("shows completion credit beside a shared list toggle", () =>
  Effect.gen(function* () {
    const board = yield* scene(sharedDone, routinesView.id);
    board
      .expect(checkbox("Undo Set the table"))
      .toHaveCount(1)
      .expect(Locator.text("Done by Max", { exact: true }))
      .toHaveCount(1);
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
      .expectMount(TrackMenuRoot())
      .expectMount(TrackOpenTabPress({}))
      .expectMount(RevealTab({}))
      .expectMount(ReturnEditorFocus({ open: false, targetId: null }))
      .loaded("members", household)
      .loaded("tasks", definitions([today]))
      .loaded("views", [{ ...personView, range: "week" }])
      .loaded("occurrences", [today, tomorrow])
      .expectMount(KeepTaskMenuFocus({}))
      .expectMount(HoldTaskTitle({}));
    expectRowMenus(board)
      .expect(Locator.text("Today", { exact: true }))
      .toExist()
      .expect(Locator.text("Wed, Dec 2", { exact: true }))
      .toExist()
      .expect(checkbox("Mark Feed cat done for Rosa today"))
      .toExist()
      .expect(checkbox("Mark Feed cat done for Rosa on Wed, Dec 2"))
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
      .expect(mark)
      .toExist()
      .childEmit(Checkbox, key, CheckboxEvents.Toggled({ checked: true }))
      .expectExact(WriteCompletion)
      .fail(WriteCompletion, "unavailable")
      .expectExact(RefreshBoard.make({ all: true }))
      .resolve(RefreshBoard, Component.noop)
      .expect(Locator.attr("aria-checked", "false"))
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
      .expect(undo)
      .toExist()
      .childEmit(Checkbox, key, CheckboxEvents.Toggled({ checked: false }))
      .expectExact(WriteCompletion)
      .fail(WriteCompletion, "conflict")
      .expectExact(RefreshBoard.make({ all: true }))
      .resolve(RefreshBoard, Component.noop)
      .expect(Locator.attr("aria-checked", "true"))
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
      .childEmit(Menu, key, picked(board, "Skip"))
      .expectExact(WriteCompletion)
      .expect(mark)
      .toBeDisabled()
      .keepPending(WriteCompletion)
      .childEmit(Menu, key, opened)
      .expect(menu)
      .toBeAbsent()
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
      .childEmit(Menu, key, picked(board, "Unskip"))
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
      expectRowMenus(pick(board, key, "Move to Ada"))
        .expectExact(WriteTaskOrder)
        .expect(checkbox("Mark Wash dishes done for Ada"))
        .toExist()
        .fail(WriteTaskOrder, "Couldn’t move this chore. Try again.")
        .expectExact(RefreshBoard.make({ all: true }))
        .resolve(RefreshBoard, Component.noop)
        .expect(mark)
        .toExist()
        .expect(alert)
        .toHaveText("Couldn’t move this chore. Try again.");
      expectRowMenus(board);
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
        pick(board, teethMenu, "Move to Up for Grabs");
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

      expectRowMenus(board)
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

    board.loaded(
      "tasks",
      definitions([completed]).map((task) => ({
        ...task,
        schedule: AfterCompletionSchedule.make({ start: day, everyDays: 1 }),
      })),
    );
    pick(board, teethMenu, "Move to Up for Grabs")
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

    expectRowMenus(pick(board, teethMenu, "Move to Up for Grabs"))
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
      .toBeDisabled()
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

const sharedChore = (status: "pending" | "done", completedBy: string | null = null) => ({
  ...sharedDone,
  slots: [{ memberId: null, status, completedBy, at: null }],
});

const who = Locator.attr("data-part", "task-who");

for (const { name, occurrence, words } of [
  { name: "everyone who can do it", occurrence: sharedChore("pending"), words: "Ada, Max or Sam" },
  { name: "anyone", occurrence: pending, words: "Anyone" },
  { name: "a plain Done when nobody was recorded", occurrence: sharedChore("done"), words: "Done" },
]) {
  it.effect(`names ${name} on the second line of a shared chore`, () =>
    Effect.gen(function* () {
      const board = yield* scene(occurrence, routinesView.id);
      board.expect(who).toHaveText(words);
    }),
  );
}

const alpha = exampleOccurrence("Alpha", { assignees: ["ada"] });

const bravo = exampleOccurrence("Bravo", { assignees: ["ada"] });

const menuKey = (id: string) => JSON.stringify(["member:ada", JSON.stringify([id, null])]);

const adaColumn = Effect.gen(function* () {
  const board = yield* scene(alpha);

  return expectRowMenus(
    board.loaded("tasks", definitions([alpha, bravo])).loaded("occurrences", [alpha, bravo]),
  );
});

const menuitem = (name: string) => HtmlLocator.role("menuitem", { name });

const opened = MenuEvents.RequestedOpen({ reason: "trigger-press", triggerId: null });

it.effect("disables Move up on the first chore and Move down on the last", () =>
  Effect.gen(function* () {
    const board = yield* adaColumn;
    board
      .childEmit(Menu, menuKey("Alpha"), opened)
      .expect(menuitem("Move up"))
      .toHaveAttribute("data-disabled")
      .expect(menuitem("Move down"))
      .toHaveAttribute("data-disabled", false)
      .childEmit(Menu, menuKey("Alpha"), MenuEvents.RequestedClose({ reason: "escape-key" }))
      .childEmit(Menu, menuKey("Bravo"), opened)
      .expect(menuitem("Move up"))
      .toHaveAttribute("data-disabled", false)
      .expect(menuitem("Move down"))
      .toHaveAttribute("data-disabled");
  }),
);

it.effect("announces the new position after moving a chore down", () =>
  Effect.gen(function* () {
    const board = yield* adaColumn;
    const [first, second] = definitions([alpha, bravo]);
    pick(board, menuKey("Alpha"), "Move down")
      .expectExact(WriteTaskOrder)
      .resolve(WriteTaskOrder, undefined)
      .loaded("tasks", [
        { ...first!, position: 1, version: "2" },
        { ...second!, position: 0, version: "2" },
      ])

      .loaded("occurrences", [alpha, bravo])
      .expect(Locator.attr("data-part", "task-announcement"))
      .toHaveText("Alpha is 2 of 2 in Ada.");
  }),
);

it.effect("names whoever else finished a task that now has one owner", () =>
  Effect.gen(function* () {
    const board = yield* scene(
      { ...sharedChore("done", "max"), assignees: ["ada"] },
      routinesView.id,
    );

    board.expect(Locator.text("Done by Max", { exact: true })).toExist();
  }),
);

const charlie = exampleOccurrence("Charlie", { assignees: ["ada"] });

const threeTasks = definitions([alpha, bravo, charlie]);

/** Charlie asked to move up twice, with the first save still on its way. */
const twoStepsQueued = Effect.gen(function* () {
  const board = yield* scene(alpha);

  board.loaded("tasks", threeTasks).loaded("occurrences", [alpha, bravo, charlie]);
  expectRowMenus(board);
  pick(board, menuKey("Charlie"), "Move up").keepPending(WriteTaskOrder);

  return pick(board, menuKey("Charlie"), "Move up").keepPending(WriteTaskOrder);
});

const announcement = Locator.attr("data-part", "task-announcement");

it.effect("frees the board when a queued step has no neighbor left to pass", () =>
  Effect.gen(function* () {
    const board = yield* twoStepsQueued;
    board
      .loaded("tasks", [threeTasks[1]!, threeTasks[2]!])
      .keepPending(WriteTaskOrder)
      .loaded("occurrences", [bravo, charlie])
      .resolve(WriteTaskOrder, undefined)
      .loaded("tasks", [
        { ...threeTasks[1]!, position: 1 },
        { ...threeTasks[2]!, position: 0 },
      ])
      .loaded("occurrences", [bravo, charlie])
      .expect(checkbox("Mark Bravo done for Ada"))
      .toBeDisabled(false)
      .childEmit(Menu, menuKey("Charlie"), opened)
      .expect(menuitem("Move down"))
      .toHaveAttribute("data-disabled", false)
      .expect(announcement)
      .toHaveText("Charlie is 1 of 2 in Ada.");
  }),
);

it.effect("frees the board when the view changes before a queued step runs", () =>
  Effect.gen(function* () {
    const board = yield* twoStepsQueued;
    board
      .loaded("views", [{ ...personView, id: "another" }])
      .keepPending(WriteTaskOrder)
      .resolve(WriteTaskOrder, undefined)
      .loaded("tasks", threeTasks)
      .loaded("occurrences", [alpha, bravo, charlie]);
    expectRowMenus(board)
      .expect(checkbox("Mark Bravo done for Ada"))
      .toBeDisabled(false)
      .childEmit(Menu, menuKey("Charlie"), opened)
      .expect(menuitem("Move up"))
      .toHaveAttribute("data-disabled", false);
  }),
);

it.effect("frees the board when the task of a queued step is deleted", () =>
  Effect.gen(function* () {
    const board = yield* twoStepsQueued;
    board
      .loaded("tasks", [threeTasks[0]!, threeTasks[1]!])
      .keepPending(WriteTaskOrder)
      .loaded("occurrences", [alpha, bravo])
      .resolve(WriteTaskOrder, undefined)
      .loaded("tasks", [threeTasks[0]!, threeTasks[1]!])
      .loaded("occurrences", [alpha, bravo])
      .expect(checkbox("Mark Bravo done for Ada"))
      .toBeDisabled(false)
      .childEmit(Menu, menuKey("Alpha"), opened)
      .expect(menuitem("Move down"))
      .toHaveAttribute("data-disabled", false);
  }),
);

it.effect("leaves every box on while a move is being saved and sends no tick", () =>
  Effect.gen(function* () {
    const board = yield* adaColumn;
    pick(board, menuKey("Alpha"), "Move down")
      .expectExact(WriteTaskOrder)
      .expect(checkbox("Mark Alpha done for Ada"))
      .toBeDisabled(false)
      .expect(checkbox("Mark Bravo done for Ada"))
      .toBeDisabled(false)
      .keepPending(WriteTaskOrder)
      .childEmit(Checkbox, menuKey("Bravo"), CheckboxEvents.Toggled({ checked: true }))
      .expectExact(WriteTaskOrder)
      .resolve(WriteTaskOrder, undefined)
      .loaded("tasks", definitions([alpha, bravo]))
      .loaded("occurrences", [alpha, bravo]);
  }),
);

/** Alpha, Bravo and Charlie in Ada's column, before anything is saved. */
const threeChores = Effect.gen(function* () {
  const board = yield* scene(alpha);

  return expectRowMenus(
    board.loaded("tasks", threeTasks).loaded("occurrences", [alpha, bravo, charlie]),
  );
});

const withoutAlpha = [threeTasks[1]!, threeTasks[2]!];

for (const action of ["menu", "drop"] as const) {
  it.effect(`frees the board when a chore is deleted during its move by ${action}`, () =>
    Effect.gen(function* () {
      const board = yield* threeChores;

      if (action === "menu") {
        pick(board, menuKey("Alpha"), "Move to Up for Grabs");
      } else {
        const item = JSON.stringify({
          viewId: personView.id,
          sectionId: "member:ada",
          rowId: "Alpha",
          version: "1",
        });

        board.childEmit(
          DragArea,
          personView.id,
          DragAreaEvents.Dropped({ item, zone: "unassigned", placement: "inside" }),
        );
      }

      expectRowMenus(board)
        .expectExact(WriteTaskOrder)
        .keepPending(WriteTaskOrder)
        .loaded("tasks", withoutAlpha);
      expectRowMenus(board)
        .keepPending(WriteTaskOrder)
        .loaded("occurrences", [bravo, charlie])
        .fail(WriteTaskOrder, "The board changed on another device. Try moving the chore again.")
        .expectExact(RefreshBoard.make({ all: true }))
        .resolve(RefreshBoard, Component.noop)
        .childEmit(Menu, menuKey("Bravo"), opened)
        .expect(menuitem("Move down"))
        .toHaveAttribute("data-disabled", false);
    }),
  );
}

it.effect("frees the board when a chore is deleted while its tick is being saved", () =>
  Effect.gen(function* () {
    const board = yield* threeChores;
    board
      .childEmit(Checkbox, menuKey("Alpha"), CheckboxEvents.Toggled({ checked: true }))
      .expectExact(WriteCompletion)
      .keepPending(WriteCompletion)
      .loaded("tasks", withoutAlpha);
    expectRowMenus(board)
      .keepPending(WriteCompletion)
      .loaded("occurrences", [bravo, charlie])
      .fail(WriteCompletion, "unavailable")
      .expectExact(RefreshBoard.make({ all: true }))
      .resolve(RefreshBoard, Component.noop)
      .childEmit(Menu, menuKey("Bravo"), opened)
      .expect(menuitem("Move down"))
      .toHaveAttribute("data-disabled", false);
  }),
);
