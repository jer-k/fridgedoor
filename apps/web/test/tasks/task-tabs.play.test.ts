import { ListTaskOccurrences } from "#queries/task-board";
import { it } from "@effect/vitest";
import { Deferred, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { TaskBoardNoDeps, WriteCompletion, WriteTaskOrder } from "../../src/tasks/task-board.ts";
import { TaskRoutineMessage, WriteRoutineStep } from "../../src/tasks/task-routine.ts";
import { boardFake, boardProps, exampleOccurrence, withTaskRevisions } from "./board-fixtures.ts";
import { TaskTabsCase } from "./task-board.cases.ts";

const board = HtmlLocator.role("tab", { name: "Board" });

const routine = HtmlLocator.role("tab", { name: "My routine" });

const streaks = HtmlLocator.role("tab", { name: "Streaks" });

const addTask = HtmlLocator.role("button", { name: "Add task" });

const changePerson = HtmlLocator.role("button", { name: "Change person" });

const picker = HtmlLocator.role("heading", { name: "Whose routine?" });

const alert = HtmlLocator.role("alert");

const selected = { "aria-selected": "true" };

const saving = Locator.text("Saving your step…");

const occurrence = exampleOccurrence("Wash dishes");

const mark = HtmlLocator.role("checkbox", { name: "Mark Wash dishes done" });

const undo = HtmlLocator.role("checkbox", { name: "Undo Wash dishes" });

type Play = Pick<Effect.Success<ReturnType<typeof makeBoard>>, "click" | "expect" | "focus">;

const boardPlay = <A, E>(
  overrides: Layer.Layer<A, E>,
  run: (play: Play) => Effect.Effect<void, unknown>,
) =>
  Effect.gen(function* () {
    const play = yield* makeBoard();
    yield* run(play);
  }).pipe(
    Effect.provide(
      Layer.merge(boardFake([occurrence]), overrides).pipe(Layer.provideMerge(TestHost.layer())),
    ),
  );

const makeBoard = () => HtmlPlay.make(TaskBoardNoDeps, boardProps);

it.effect("shows a finished completion after leaving the Board while it saved", () => {
  let current = occurrence;

  const writes = Layer.merge(
    ListTaskOccurrences.toLayer(() => Effect.sync(() => [withTaskRevisions(current)])),
    WriteCompletion.toLayer(({ patchStatus }) =>
      Effect.sleep("1 second").pipe(
        Effect.andThen(
          Effect.sync(() => {
            current = {
              ...current,
              slots: current.slots.map((slot) => ({ ...slot, status: patchStatus })),
            };
          }),
        ),
      ),
    ),
  );

  return boardPlay(writes, (play) =>
    Effect.gen(function* () {
      yield* play.click(mark);
      yield* play.expect(streaks).toHaveAttributes({ "aria-selected": "false" });
      yield* play.click(streaks);
      yield* play.expect(streaks).toHaveAttributes(selected);
      yield* TestClock.adjust("1 second");
      yield* play.expect(alert).toHaveText("");
      yield* play.click(board);
      yield* play.expect(Locator.and(undo, Locator.attr("aria-checked", "true"))).toExist();
      yield* play.expect(undo).toBeDisabled(false);
    }),
  );
});

it.effect("shows a failed completion on the tab that is open", () =>
  boardPlay(
    WriteCompletion.toLayer(() =>
      Effect.sleep("1 second").pipe(Effect.andThen(Effect.fail("unavailable" as const))),
    ),
    (play) =>
      Effect.gen(function* () {
        yield* play.click(mark);
        yield* play.click(streaks);
        yield* TestClock.adjust("1 second");
        yield* play
          .expect(alert)
          .toHaveText("Couldn’t confirm the change. Check its status before trying again.");
        yield* play.click(board);
        yield* play.expect(Locator.and(mark, Locator.attr("aria-checked", "false"))).toExist();
      }),
  ),
);

const moveToAda = (play: Play) =>
  Effect.gen(function* () {
    yield* play.click(HtmlLocator.role("button", { name: "Actions for Wash dishes" }));
    yield* play.click(HtmlLocator.role("menuitem", { name: "Move to Ada" }));
    yield* play.click(streaks);
    yield* play.expect(streaks).toHaveAttributes(selected);
    yield* TestClock.adjust("1 second");
  });

it.effect("shows a refused order on the tab that is open", () =>
  boardPlay(
    WriteTaskOrder.toLayer(() =>
      Effect.sleep("1 second").pipe(Effect.andThen(Effect.fail("The board changed."))),
    ),
    (play) =>
      Effect.gen(function* () {
        yield* moveToAda(play);
        yield* play.expect(alert).toHaveText("The board changed.");
      }),
  ),
);

it.effect("confirms a saved order without an error while another tab is open", () =>
  boardPlay(Layer.empty, (play) =>
    Effect.gen(function* () {
      yield* moveToAda(play);
      yield* play.expect(Locator.text("Chore moved.")).toExist();
      yield* play.expect(alert).toHaveText("");
    }),
  ),
);

/** Opens Ada's routine and checks off a step whose save waits for `finish`. */
const duringStepSave = (
  issue: "unavailable" | null,
  run: (play: Play, finish: Effect.Effect<void>) => Effect.Effect<void, unknown>,
) =>
  Effect.gen(function* () {
    const write = yield* Deferred.make<void>();

    const overrides = WriteRoutineStep.toLayer(({ memberId, day, timeZone }) =>
      Deferred.await(write).pipe(
        Effect.as(TaskRoutineMessage.FinishedWrite({ memberId, day, timeZone, issue })),
      ),
    );

    const play = yield* HtmlPlay.fromCase({
      ...TaskTabsCase,
      layer: Layer.merge(TaskTabsCase.layer ?? Layer.empty, overrides),
    });

    yield* play.click(routine);
    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.click(HtmlLocator.role("button", { name: "Mark done: Brush teeth" }));
    yield* play.expect(saving).toExist();

    const finish = Deferred.succeed(write, undefined).pipe(Effect.asVoid);

    yield* run(play, finish);
  }).pipe(Effect.provide(TestHost.layer()));

const opening = (tab: string) => Locator.text(`Opening ${tab} once your step is saved.`);

it.effect("follows the last tab pressed during a step save once it succeeds", () =>
  duringStepSave(null, (play, finish) =>
    Effect.gen(function* () {
      for (const tab of [board, streaks, addTask, changePerson])
        yield* play.expect(tab).toBeDisabled(false);

      yield* play.click(board);
      yield* play.expect(opening("Board")).toExist();
      yield* play.click(streaks);
      yield* play.expect(opening("Streaks")).toExist();
      yield* play.expect(routine).toHaveAttributes(selected);
      yield* finish;
      yield* play.expect(streaks).toHaveAttributes(selected);
    }),
  ),
);

it.effect("forgets the pressed tab when the step save fails", () =>
  duringStepSave("unavailable", (play, finish) =>
    Effect.gen(function* () {
      yield* play.click(streaks);
      yield* finish;
      yield* play
        .expect(
          Locator.text("Couldn’t confirm that change. Check your routine before trying again."),
        )
        .toExist();
      yield* play.expect(routine).toHaveAttributes(selected);
    }),
  ),
);

it.effect("forgets the pressed tab when the task editor opens", () =>
  duringStepSave(null, (play, finish) =>
    Effect.gen(function* () {
      yield* play.click(streaks);
      yield* play.click(addTask);
      yield* play.expect(HtmlLocator.role("dialog")).toExist();
      yield* finish;
      yield* play.expect(saving).toBeAbsent();
      yield* play.expect(routine).toHaveAttributes(selected);
    }),
  ),
);

it.effect("changes person after the step save", () =>
  duringStepSave(null, (play, finish) =>
    Effect.gen(function* () {
      yield* play.click(streaks);
      yield* play.click(changePerson);
      yield* play.expect(Locator.text("Changing person once your step is saved.")).toExist();
      yield* finish;
      yield* play.expect(picker).toExist();
      yield* play.expect(routine).toHaveAttributes(selected);
    }),
  ),
);

it.effect("keeps the person when the step save fails", () =>
  duringStepSave("unavailable", (play, finish) =>
    Effect.gen(function* () {
      yield* play.click(changePerson);
      yield* finish;
      yield* play.expect(saving).toBeAbsent();
      yield* play.expect(changePerson).toExist();
      yield* play.expect(picker).toBeAbsent();
    }),
  ),
);

it.effect("opens a tab pressed after Change person", () =>
  duringStepSave(null, (play, finish) =>
    Effect.gen(function* () {
      yield* play.click(changePerson);
      yield* play.click(streaks);
      yield* play.expect(opening("Streaks")).toExist();
      yield* finish;
      yield* play.expect(streaks).toHaveAttributes(selected);
    }),
  ),
);
