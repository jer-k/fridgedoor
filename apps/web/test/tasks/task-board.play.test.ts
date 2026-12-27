import { BoardReadFailed, ListTaskOccurrences, ListTaskViews } from "#queries/task-board";
import { HttpClient, HttpClientRequest } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { assert, expect, it } from "@effect/vitest";
import { Clock, Deferred, Effect, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import {
  TaskBoardEvents,
  TaskBoardMessage,
  TaskBoardNoDeps,
  WriteCompletion,
  WriteTaskOrder,
} from "../../src/tasks/task-board.ts";
import { TasksApi } from "../../src/services/api.ts";
import { TaskRoutineMessage, WriteRoutineStep } from "../../src/tasks/task-routine.ts";
import {
  boardFake,
  boardProps,
  chores,
  day,
  exampleOccurrence,
  personView,
  routinesView,
  savedViews,
  withTaskRevisions,
} from "./board-fixtures.ts";
import { TaskBoardCases, TaskTabsCase } from "./task-board.cases.ts";

it.effect("completes the selected member slot in a time-of-day row", () =>
  Effect.gen(function* () {
    const fixture = TaskBoardCases["compact-cards"];
    assert.isDefined(fixture);
    const play = yield* HtmlPlay.fromCase(fixture);
    const task = "Pack the cooler and refill everyone's water bottles for the picnic";
    const ada = HtmlLocator.role("checkbox", { name: `Mark ${task} done for Ada` });
    const max = HtmlLocator.role("checkbox", { name: `Mark ${task} done for Max` });
    const undoMax = HtmlLocator.role("checkbox", { name: `Undo ${task} for Max` });

    yield* play.click(HtmlLocator.role("button", { name: "Board view: By person" }));
    yield* play.click(HtmlLocator.role("menuitemradio", { name: "By time of day" }));
    yield* play.click(max);
    yield* TestClock.adjust("1 second");

    yield* play.expect(undoMax).toBeDisabled(false);
    yield* play.expect(Locator.and(undoMax, Locator.attr("aria-checked", "true"))).toExist();
    yield* play.expect(Locator.and(ada, Locator.attr("aria-checked", "false"))).toExist();
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("switches task panels with the keyboard while preserving the saved board view", () =>
  Effect.gen(function* () {
    const write = yield* Deferred.make<void>();

    const pendingWrite = WriteRoutineStep.toLayer(({ memberId, day, timeZone }) =>
      Deferred.await(write).pipe(
        Effect.as(
          TaskRoutineMessage.FinishedWrite({ memberId, day, timeZone, issue: "unavailable" }),
        ),
      ),
    );

    const play = yield* HtmlPlay.fromCase({
      ...TaskTabsCase,
      layer: Layer.merge(TaskTabsCase.layer ?? Layer.empty, pendingWrite),
    });

    const board = HtmlLocator.role("tab", { name: "Board" });
    const routine = HtmlLocator.role("tab", { name: "My routine" });
    const streaks = HtmlLocator.role("tab", { name: "Streaks" });
    const panel = (name: string) => HtmlLocator.role("tabpanel", { name });
    const view = HtmlLocator.role("button", { name: /^Board view:/ });

    yield* play.expect(HtmlLocator.role("tablist", { name: "Tasks" })).toExist();
    yield* play.expect(HtmlLocator.role("tab")).toHaveCount(3);
    yield* play.expect(board).toHaveAttributes({ "aria-selected": "true", tabindex: "0" });
    yield* play.expect(panel("Board")).toExist();
    yield* play.focus(board);
    yield* play.press("ArrowRight");
    yield* play.expect(routine).toBeFocused();
    yield* play.expect(panel("Board")).toExist();
    yield* play.click(routine);
    yield* play.expect(routine).toHaveAttribute("aria-selected", "true");
    yield* play.expect(view).toBeAbsent();
    yield* play.expect(panel("My routine")).toExist();
    yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent();
    yield* play.click(HtmlLocator.role("button", { name: "Ada" }));
    yield* play.expect(HtmlLocator.role("button", { name: "Change person" })).toBeFocused();
    yield* play.click(HtmlLocator.role("button", { name: "Mark done: Brush teeth" }));
    yield* play.click(board);
    yield* play.expect(panel("My routine")).toExist();
    yield* play.expect(Locator.text("Opening Board once your step is saved.")).toExist();
    yield* Deferred.succeed(write, undefined);
    yield* play.expect(Locator.text("Opening Board once your step is saved.")).toBeAbsent();
    yield* play.expect(board).toHaveAttribute("aria-selected", "false");

    yield* play.focus(routine);
    yield* play.press("End");
    yield* play.expect(streaks).toBeFocused();
    yield* play.click(streaks);
    yield* play.expect(panel("Streaks")).toExist();
    yield* play.expect(HtmlLocator.role("heading", { name: "Household chore streaks" })).toExist();
    yield* play.press("Home");
    yield* play.expect(board).toBeFocused();
    yield* play.click(board);
    yield* play.expect(view).toHaveText("School mornings and weekend household jobs");
    yield* play.click(view);

    const customView = HtmlLocator.role("menuitemradio", {
      name: "School mornings and weekend household jobs",
    });

    yield* play.expect(customView).toHaveAttribute("aria-checked", "true");
    yield* play.click(HtmlLocator.role("menuitemradio", { name: "By person" }));
    yield* play.expect(view).toHaveText("By person");
    yield* play.click(routine);
    yield* play.expect(HtmlLocator.role("heading", { name: "Whose routine?" })).toExist();
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("starts live work only for the mounted live board and rolls over at local midnight", () =>
  Effect.gen(function* () {
    const beforeMidnight = Date.parse("2026-12-02T07:59:59Z");
    yield* TestClock.setTime(beforeMidnight);

    let opened = 0;
    let closed = 0;

    const changes = Stream.unwrap(
      Effect.acquireRelease(
        Effect.sync(() => {
          opened++;

          return Stream.make("ready" as const).pipe(Stream.concat(Stream.never));
        }),
        () =>
          Effect.sync(() => {
            closed++;
          }),
      ),
    );

    const board = boardFake([], [], undefined, changes);
    const props = { timeZone: "America/Los_Angeles", initialTime: beforeMidnight };
    const date = Locator.inside(Locator.attr("data-part", "task-header"), Locator.tag("p"));

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...props, live: false });
      yield* play.expect(HtmlLocator.role("button", { name: "Board view: By person" })).toExist();
      expect(opened).toBe(0);
    }).pipe(Effect.provide(board), Effect.scoped);

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...props, live: true });
      yield* play.expect(date).toHaveText(/Dec 1/);
      expect(opened).toBe(1);
      expect(closed).toBe(0);

      yield* TestClock.adjust("1 second");

      yield* play.expect(date).toHaveText(/Dec 2/);
      expect(
        play.root.entry(ListTaskOccurrences, {
          from: "2026-12-02T08:00:00.000Z",
          to: "2026-12-03T08:00:00.000Z",
          timeZone: props.timeZone,
        }),
      ).toBeDefined();
      expect(opened).toBe(1);
    }).pipe(Effect.provide(board), Effect.scoped);

    expect(closed).toBe(1);
    yield* TestClock.adjust("3 days");
    expect(opened).toBe(1);
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("renders a pending optimistic write immediately and restores the row on failure", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
    const mark = HtmlLocator.role("checkbox", { name: "Mark Wash dishes done" });
    const undo = HtmlLocator.role("checkbox", { name: "Undo Wash dishes" });

    yield* play.click(mark);
    yield* play.expect(Locator.and(undo, Locator.attr("aria-checked", "true"))).toExist();
    yield* play.expect(undo).toBeDisabled(false);

    yield* TestClock.adjust("1 second");

    yield* play.expect(Locator.and(mark, Locator.attr("aria-checked", "false"))).toExist();
    yield* play
      .expect(HtmlLocator.role("alert"))
      .toHaveText("Couldn’t confirm the change. Check its status before trying again.");
  }).pipe(
    Effect.provide(
      Layer.merge(
        boardFake([exampleOccurrence("Wash dishes")]),
        WriteCompletion.toLayer(() =>
          Effect.sleep("1 second").pipe(Effect.andThen(Effect.fail("unavailable" as const))),
        ),
      ).pipe(Layer.provideMerge(TestHost.layer())),
    ),
  ),
);

it.effect("waits through a backward clock adjustment and resamples on visibility", () =>
  Effect.gen(function* () {
    const midnight = Date.parse("2026-12-02T08:00:00Z");
    const start = midnight - 1000;
    yield* TestClock.setTime(start);

    const clock = yield* Clock.Clock;
    let wallOffset = 0;
    const currentTimeMillisUnsafe = () => clock.currentTimeMillisUnsafe() + wallOffset;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, {
        live: true,
        timeZone: "America/Los_Angeles",
        initialTime: start,
      });

      const date = Locator.inside(Locator.attr("data-part", "task-header"), Locator.tag("p"));
      yield* play.expect(date).toHaveText(/Dec 1/);

      wallOffset = -600_000;
      yield* TestClock.adjust("1 second");
      yield* play.expect(date).toHaveText(/Dec 1/);

      yield* TestClock.adjust(599_999);
      yield* play.expect(date).toHaveText(/Dec 1/);
      yield* TestClock.adjust(1);
      yield* play.expect(date).toHaveText(/Dec 2/);

      yield* TestHost.setVisible(false);
      wallOffset += 86_400_000;
      yield* TestHost.setVisible(true);
      yield* play.expect(date).toHaveText(/Dec 3/);
    }).pipe(
      Effect.provideService(Clock.Clock, {
        ...clock,
        currentTimeMillisUnsafe,
        currentTimeMillis: Effect.sync(currentTimeMillisUnsafe),
      }),
    );
  }).pipe(Effect.provide(Layer.merge(boardFake([]), TestHost.layer()))),
);

it.effect(
  "keeps both shared toggles patched through a stale refetch and rolls back only the write",
  () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(boardProps.initialTime);
      const changes = yield* Queue.unbounded<"changed">();
      const write = yield* Deferred.make<void, "unavailable">();
      const shared = exampleOccurrence("Set the table", { assignees: ["ada", "max"] });
      const other = exampleOccurrence("Wash dishes");
      let occurrences = [shared, other];

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...boardProps, live: true });
        const markAda = HtmlLocator.role("checkbox", { name: "Mark Set the table done for Ada" });
        const markMax = HtmlLocator.role("checkbox", { name: "Mark Set the table done for Max" });
        const updated = HtmlLocator.role("checkbox", { name: "Undo Wash dishes" });

        yield* play.click(markAda);
        occurrences = [
          shared,
          {
            ...other,
            slots: other.slots.map((slot) => ({ ...slot, status: "done", completedBy: "rosa" })),
          },
        ];
        yield* Queue.offer(changes, "changed");
        yield* TestHost.settle;
        yield* play.expect(updated).toExist();

        for (const name of ["Ada", "Max"]) {
          const undo = HtmlLocator.role("checkbox", { name: `Undo Set the table for ${name}` });
          yield* play.expect(Locator.and(undo, Locator.attr("aria-checked", "true"))).toExist();
          yield* play.expect(undo).toBeDisabled(false);
        }

        yield* Deferred.fail(write, "unavailable");
        yield* play
          .expect(HtmlLocator.role("alert"))
          .toHaveText("Couldn’t confirm the change. Check its status before trying again.");

        for (const mark of [markAda, markMax]) {
          yield* play.expect(Locator.and(mark, Locator.attr("aria-checked", "false"))).toExist();
          yield* play.expect(mark).toBeDisabled(false);
        }

        yield* play.expect(updated).toExist();
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            boardFake(occurrences, undefined, undefined, Stream.fromQueue(changes)),
            ListTaskOccurrences.toLayer(() => Effect.sync(() => occurrences)),
            WriteCompletion.toLayer(() => Deferred.await(write)),
            TestHost.layer(),
          ),
        ),
      );
    }),
);

for (const editor of ["task", "view"] as const) {
  it.effect(`preserves the ${editor} draft through a failed board read and live recovery`, () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(boardProps.initialTime);
      const changes = yield* Queue.unbounded<"changed">();
      const chore = exampleOccurrence("Pack lunches");

      let reads: Effect.Effect<ReadonlyArray<typeof chore>, BoardReadFailed> = Effect.succeed([
        chore,
      ]);

      const refresh = Queue.offer(changes, "changed").pipe(
        Effect.andThen(Effect.yieldNow),
        Effect.andThen(TestHost.settle),
      );

      const board = boardFake([chore], undefined, undefined, Stream.fromQueue(changes));

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...boardProps, live: true });
        const task = HtmlLocator.role("button", { name: chore.title });

        const input = HtmlLocator.role("textbox", {
          name: editor === "task" ? "Title" : "View name",
        });

        const readStatus = () =>
          play.root.entry(ListTaskOccurrences, {
            from: `${day}T00:00:00.000Z`,
            to: "2026-12-02T00:00:00.000Z",
            timeZone: boardProps.timeZone,
          })?.stored?._tag;

        if (editor === "task") {
          yield* play.click(task);
        } else {
          yield* play.click(HtmlLocator.role("button", { name: "Board view: By person" }));
          yield* play.click(HtmlLocator.role("menuitem", { name: "Edit view" }));
        }

        yield* play.type(input, "Unsaved draft");
        reads = Effect.fail(new BoardReadFailed({}));
        yield* refresh;
        expect(readStatus()).toBe("Failure");
        yield* play.expect(input).toHaveValue("Unsaved draft");

        reads = Effect.succeed([chore]);
        yield* refresh;
        yield* play.expect(task).toExist();
        expect(readStatus()).toBe("Success");
        yield* play.expect(input).toHaveValue("Unsaved draft");
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            board,
            ListTaskOccurrences.toLayer(() => reads),
            TestHost.layer(),
          ),
        ),
      );
    }),
  );
}

it.effect("keeps a stale task menu closed when a live change recovers the board read", () =>
  Effect.gen(function* () {
    yield* TestClock.setTime(boardProps.initialTime);
    const changes = yield* Queue.unbounded<"changed">();
    const chore = exampleOccurrence("Pack lunches");

    let reads: Effect.Effect<ReadonlyArray<typeof chore>, BoardReadFailed> = Effect.succeed([
      chore,
    ]);

    let writes = 0;

    const refresh = Queue.offer(changes, "changed").pipe(
      Effect.andThen(Effect.yieldNow),
      Effect.andThen(TestHost.settle),
    );

    const board = boardFake([chore], undefined, undefined, Stream.fromQueue(changes));

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, { ...boardProps, live: true });
      const actions = HtmlLocator.role("button", { name: "Actions for Pack lunches" });
      const skip = HtmlLocator.role("menuitem", { name: "Skip" });
      const undo = HtmlLocator.role("menuitem", { name: "Undo" });

      yield* play.click(actions);
      yield* play.expect(skip).toExist();
      reads = Effect.fail(new BoardReadFailed({}));
      yield* refresh;
      yield* play.expect(actions).toHaveAttribute("aria-expanded", "false");

      const completed = exampleOccurrence(chore.id, {
        slots: [{ memberId: null, status: "done", completedBy: null, at: null }],
      });

      reads = Effect.succeed([completed]);
      yield* refresh;
      const checked = HtmlLocator.role("checkbox", { name: "Undo Pack lunches" });
      yield* play.expect(checked).toHaveAttribute("aria-checked", "true");
      yield* play.expect(actions).toHaveAttribute("aria-expanded", "false");
      yield* play.click(actions);
      yield* play.expect(undo).toExist();
      yield* play.expect(skip).toBeAbsent();
      expect(writes).toBe(0);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          board,
          ListTaskOccurrences.toLayer(() => reads),
          WriteCompletion.toLayer(() =>
            Effect.sync(() => {
              writes++;
            }),
          ),
        ).pipe(Layer.provideMerge(TestHost.layer())),
      ),
    );
  }),
);

for (const actor of ["Ada", "Sam"] as const) {
  it.effect(`uses a fresh Undo after ${actor} replaces a shared completion`, () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(boardProps.initialTime);

      const chore = exampleOccurrence("Pack lunches", {
        assignees: ["ada", "sam"],
        slots: [{ memberId: null, status: "done", completedBy: "ada", at: null }],
      });

      const replacement = {
        ...chore,
        slots: chore.slots.map((slot) => ({
          ...slot,
          completedBy: actor.toLowerCase(),
          slotVersion: "replacement",
        })),
      };

      let occurrences = [chore];
      const observations: Array<{ slotVersion: string; actorVersion: string | null }> = [];

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
        const actions = HtmlLocator.role("button", { name: "Actions for Pack lunches for Ada" });
        const undo = HtmlLocator.role("menuitem", { name: "Undo" });
        const check = HtmlLocator.role("checkbox", { name: "Mark Pack lunches done for Ada" });

        yield* play.click(actions);
        yield* play.expect(undo).toExist();
        yield* play.click(undo);
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/Check its status/);
        yield* play.expect(Locator.text(`Done by ${actor}`, { exact: true })).toExist();
        expect(observations).toHaveLength(1);
        yield* play.click(actions);
        yield* play.click(undo);
        yield* play.expect(check).toHaveAttribute("aria-checked", "false");
        expect(observations).toEqual([
          {
            taskVersion: chore.taskVersion,
            slotVersion: chore.slots[0]?.slotVersion,
            actorVersion: "1",
          },
          { taskVersion: chore.taskVersion, slotVersion: "replacement", actorVersion: "1" },
        ]);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            boardFake([chore]),
            ListTaskOccurrences.toLayer(() => Effect.sync(() => occurrences)),
            WriteCompletion.toLayer(({ observed, status }) => {
              expect(status).toBe("undo");
              observations.push(observed);

              if (observations.length === 1) {
                occurrences = [replacement];

                return Effect.fail("conflict");
              }

              occurrences = [exampleOccurrence(chore.id, { assignees: chore.assignees })];

              return Effect.void;
            }),
            TestHost.layer(),
          ),
        ),
      );
    }),
  );
}

it.effect("repairs the route once when the selected view is deleted remotely", () =>
  Effect.gen(function* () {
    let views = savedViews;
    const props = { ...boardProps, viewId: routinesView.id };

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, props);

      yield* play.click(HtmlLocator.role("button", { name: `Board view: ${routinesView.name}` }));
      yield* play.click(HtmlLocator.role("menuitem", { name: "Edit view" }));
      expect(play.root.emitted).toEqual([]);

      views = [personView];
      play.root.send(TaskBoardMessage.ReceivedChange());
      yield* TestHost.settle;
      yield* play
        .expect(Locator.text("This view was deleted on another device.", { exact: true }))
        .toExist();

      const fallback = TaskBoardEvents.RequestedView({ viewId: personView.id });
      expect(play.root.emitted).toEqual([fallback]);

      yield* play.click(HtmlLocator.role("button", { name: "Close" }));
      play.root.send(TaskBoardMessage.ReceivedChange());
      yield* TestHost.settle;
      expect(play.root.emitted).toEqual([fallback]);

      play.root.setProps({ ...props, viewId: personView.id });
      views = [];
      play.root.send(TaskBoardMessage.ReceivedChange());
      yield* TestHost.settle;
      expect(play.root.emitted).toEqual([
        fallback,
        TaskBoardEvents.RequestedView({ viewId: undefined }),
      ]);
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          boardFake([]),
          ListTaskViews.toLayer(() => Effect.sync(() => views)),
          TestHost.layer(),
        ),
      ),
    );
  }),
);

it.effect(
  "preserves the morning occurrence on rename and updates its completion slots on edit",
  () => {
    const [teeth] = chores;

    if (!teeth) throw new Error("Expected the Brush teeth fixture");

    const done = { memberId: "ada", status: "done", at: null, completedBy: "ada" } as const;

    const pending = (memberId: string | null) =>
      ({ memberId, status: "pending", at: null, completedBy: null }) as const;

    const initial = { ...teeth, slots: [done, pending("max")] };

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, {
        ...boardProps,
        viewId: routinesView.id,
      });

      const title = HtmlLocator.role("textbox", { name: "Title" });
      const save = HtmlLocator.role("button", { name: "Save task" });
      const renamed = HtmlLocator.role("button", { name: "Brush and floss" });

      const read = () => {
        const result = play.root.entry(ListTaskOccurrences, {
          from: `${day}T00:00:00.000Z`,
          to: "2026-12-02T00:00:00.000Z",
          timeZone: boardProps.timeZone,
        })?.stored;

        return result?._tag === "Success" ? result.value : undefined;
      };

      yield* play.click(HtmlLocator.role("button", { name: "Brush teeth" }));
      yield* play.type(title, "Brush and floss");
      yield* play.submit(save);
      expect(read()).toEqual([withTaskRevisions({ ...initial, title: "Brush and floss" })]);

      yield* play.click(renamed);
      yield* play.click(HtmlLocator.role("checkbox", { name: "Max" }));
      yield* play.click(HtmlLocator.role("checkbox", { name: "Sam" }));
      yield* play.submit(save);
      expect(read()).toEqual([
        withTaskRevisions({
          ...initial,
          title: "Brush and floss",
          assignees: ["ada", "sam"],
          slots: [done, pending("sam")],
        }),
      ]);

      yield* play.click(renamed);
      yield* play.click(HtmlLocator.role("combobox", { name: "Who completes it" }));
      yield* play.click(HtmlLocator.role("option", { name: "Anyone can do it" }));
      yield* play.submit(save);
      expect(read()).toEqual([
        withTaskRevisions({
          ...initial,
          title: "Brush and floss",
          assignees: ["ada", "sam"],
          completion: "any",
          slots: [pending(null)],
        }),
      ]);
    }).pipe(
      Effect.provide(
        Layer.merge(
          boardFake([initial], undefined, undefined, undefined, "editable"),
          TestHost.layer(),
        ),
      ),
    );
  },
);

const washDishes = exampleOccurrence("Wash dishes");

const markDishes = HtmlLocator.role("checkbox", { name: "Mark Wash dishes done" });

const dishesUnmarked = Locator.and(markDishes, Locator.attr("aria-checked", "false"));

const unconfirmed = "Couldn’t confirm the change. Check its status before trying again.";

/** A board with one chore, with `overrides` in place of its fake writes. */
const dishesBoard = <A, E, R>(overrides: Layer.Layer<A, E>, run: Effect.Effect<void, unknown, R>) =>
  run.pipe(
    Effect.provide(
      Layer.merge(boardFake([washDishes]), overrides).pipe(Layer.provideMerge(TestHost.layer())),
    ),
  );

/** The real writes, sent to a server that takes each request and never answers. */
const silentServer = (sent: Array<string>, store: () => void = () => {}) =>
  Layer.merge(WriteCompletion.layer, WriteTaskOrder.layer).pipe(
    Layer.provide(TasksApi.layer),
    Layer.provide(
      Layer.succeed(
        HttpClient.HttpClient,
        HttpClient.make((request) => {
          sent.push(request.method);
          store();

          return Effect.never;
        }).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://fridgedoor.test"))),
      ),
    ),
  );

it.effect("sends one write for two quick clicks and keeps focus on the box", () => {
  let writes = 0;

  const slow = WriteCompletion.toLayer(() =>
    Effect.suspend(() => {
      writes += 1;

      return Effect.sleep("1 second");
    }),
  );

  return dishesBoard(
    slow,
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
      const box = HtmlLocator.role("checkbox", { name: /Wash dishes/ });

      yield* play.focus(box);
      yield* play.click(box);
      yield* play.expect(box).toBeDisabled(false);
      yield* play.expect(box).toBeFocused();
      yield* play.click(box);
      assert.strictEqual(writes, 1);
      yield* TestClock.adjust("1 second");
      yield* play.expect(box).toBeFocused();
    }),
  );
});

it.effect("frees a box whose save fails and shows its real state", () => {
  let writes = 0;

  const failing = WriteCompletion.toLayer(() =>
    Effect.suspend(() => {
      writes += 1;

      return Effect.sleep("1 second").pipe(Effect.andThen(Effect.fail("unavailable" as const)));
    }),
  );

  return dishesBoard(
    failing,
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
      yield* play.click(markDishes);
      yield* TestClock.adjust("1 second");
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(unconfirmed);
      yield* play.expect(dishesUnmarked).toExist();
      yield* play.click(markDishes);
      assert.strictEqual(writes, 2);
    }),
  );
});

it.effect("frees a box after five seconds when its save gets no answer", () => {
  const sent: Array<string> = [];

  return dishesBoard(
    silentServer(sent),
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
      yield* play.click(markDishes);
      yield* TestClock.adjust("5 seconds");
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(unconfirmed);
      yield* play.expect(dishesUnmarked).toExist();
      yield* play.click(markDishes);
      assert.strictEqual(sent.length, 2);
    }),
  );
});

it.effect("frees the boxes after five seconds when a move gets no answer", () => {
  const sent: Array<string> = [];

  return dishesBoard(
    silentServer(sent),
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
      yield* play.click(HtmlLocator.role("button", { name: "Actions for Wash dishes" }));
      yield* play.click(HtmlLocator.role("menuitem", { name: "Move to Ada" }));
      yield* play.click(HtmlLocator.role("checkbox", { name: /Wash dishes/ }));
      assert.strictEqual(sent.length, 1);
      yield* TestClock.adjust("5 seconds");
      yield* play
        .expect(HtmlLocator.role("alert"))
        .toHaveText("Couldn’t move this chore. Try again.");
      yield* play.click(markDishes);
      assert.strictEqual(sent.length, 2);
    }),
  );
});

it.effect("ticks the box when its save was stored but never answered", () => {
  let current = washDishes;

  const read = ListTaskOccurrences.toLayer(() => Effect.sync(() => [withTaskRevisions(current)]));

  const store = () => {
    current = {
      ...current,
      slots: current.slots.map((slot) => ({ ...slot, status: "done" as const })),
    };
  };

  return dishesBoard(
    Layer.merge(read, silentServer([], store)),
    Effect.gen(function* () {
      const play = yield* HtmlPlay.make(TaskBoardNoDeps, boardProps);
      const undoDishes = HtmlLocator.role("checkbox", { name: "Undo Wash dishes" });

      yield* play.click(markDishes);
      yield* TestClock.adjust("5 seconds");
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(unconfirmed);
      yield* play.expect(Locator.and(undoDishes, Locator.attr("aria-checked", "true"))).toExist();
      yield* play.expect(undoDishes).toBeDisabled(false);
    }),
  );
});
