// @vitest-environment happy-dom
import { ListMembers } from "#members/queries/list-members";
import { GetTaskRoutine } from "#tasks/queries/get-task-routine";
import { assert, expect, it } from "@effect/vitest";
import { Deferred, Effect, Layer, Scheduler } from "effect";
import { Component, Router } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { AppRoute } from "#routes";
import {
  TaskRoutineMessage,
  TaskRoutineNoDeps,
  WriteRoutineStep,
} from "#tasks/components/task-routine";
import { boardFake, chores, exampleOccurrence, household, initialTime } from "./board-fixtures.ts";

const settle = Effect.promise(() => setImmediate());

it.effect("protects a routine write and restores focus when its controls disappear", () =>
  Effect.gen(function* () {
    const router = yield* Router.Router;
    const finish = yield* Deferred.make<void>();
    let members = household;
    let done = false;

    const occurrence = exampleOccurrence("teeth", { title: "Brush teeth", partOfDay: "morning" });

    const Routine = TaskRoutineNoDeps.pipe(
      Component.provide(
        Layer.mergeAll(
          boardFake(chores),
          ListMembers.toLayer(() => Effect.sync(() => members)),
          GetTaskRoutine.toLayer((query) =>
            Effect.sync(() => {
              const step = {
                occurrence,
                slot: {
                  memberId: query.memberId,
                  status: done ? ("done" as const) : ("pending" as const),
                  completedBy: done ? query.memberId : null,
                  at: null,
                  slotVersion: done ? "done-version" : "pending-version",
                },
              };

              return {
                ...query,
                steps: [step],
                current: done ? null : step,
                next: null,
                progress: { finished: done ? 1 : 0, total: 1 },
              };
            }),
          ),
          WriteRoutineStep.toLayer(({ day, memberId, timeZone, status }) =>
            Effect.gen(function* () {
              if (status === "done") yield* Deferred.await(finish);
              done = status === "done";

              return TaskRoutineMessage.FinishedWrite({ day, memberId, timeZone, issue: null });
            }),
          ),
        ),
      ),
    );

    const root = document.createElement("div");
    const outside = document.createElement("button");
    outside.textContent = "Outside the routine";
    document.body.append(root, outside);

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        root.remove();
        outside.remove();
      }),
    );

    yield* BrowserHost.mountEffect(Routine, { now: initialTime, timeZone: "UTC" }, root, {
      head: false,
    }).pipe(Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")));

    yield* settle;

    const button = (name: string) => {
      const match = [...root.querySelectorAll("button")].find((button) =>
        (button.getAttribute("aria-label") ?? button.textContent?.trim())?.endsWith(name),
      );

      assert.isDefined(match, `Expected the ${name} button in ${root.textContent}`);

      return match;
    };

    const heading = root.querySelector("h2");
    assert.isNotNull(heading);
    button("Ada").click();
    yield* settle;

    const mark = button("Mark done: Brush teeth");
    mark.focus();
    mark.click();
    yield* settle;

    expect(yield* router.push(AppRoute.Today({ search: {} }))).toBe("blocked");
    expect(document.activeElement).toBe(mark);
    yield* Deferred.succeed(finish, undefined);
    yield* settle;

    expect(mark.isConnected).toBe(false);
    expect(document.activeElement).toBe(heading);
    expect(router.blocked()).toBe(false);

    const undo = button("Undo Brush teeth (Morning)");
    undo.focus();
    undo.click();
    yield* settle;

    expect(undo.isConnected).toBe(false);
    expect(document.activeElement).toBe(heading);

    const change = button("Change person");
    change.focus();
    members = members.filter(({ id }) => id !== "ada");
    window.dispatchEvent(new Event("focus"));
    yield* settle;

    expect(change.isConnected).toBe(false);
    expect(document.activeElement).toBe(heading);

    button("Max").click();
    yield* settle;

    outside.focus();
    members = members.filter(({ id }) => id !== "max");
    window.dispatchEvent(new Event("focus"));
    yield* settle;

    expect(root.textContent).toContain("Whose routine?");
    expect(document.activeElement).toBe(outside);
    expect(yield* router.push(AppRoute.Today({ search: {} }))).toBe("navigated");
  }).pipe(Effect.provide(Router.memory({ routes: AppRoute, url: "/tasks" }))),
);
