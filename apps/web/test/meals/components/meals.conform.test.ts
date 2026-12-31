import { assert, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { HttpClient } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import { WeeklyGroceries } from "#meals/components/weekly-groceries";
import { firstLime, secondLime, weekFixture, weekProps } from "./weekly-groceries.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const box = (choice: "Add" | "In pantry", line: RegExp) =>
  HtmlLocator.role("checkbox", { name: choice }).pipe(
    Locator.inside(HtmlLocator.role("group", { name: line })),
  );

const directory = new URL("../../../../../.agents/skills/verify-meals/", import.meta.url);

async function checkTrace(trace: Observation[]) {
  if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
  await init();
  const root = "GroceryDialog";

  const spec = {
    root,
    modules: { [root]: readFileSync(new URL(`${root}.tla`, directory), "utf8") },
    config: readFileSync(new URL("Dialog.cfg", directory), "utf8"),
  };

  const accepted = conform({ ...spec, trace });
  expect(accepted.status, JSON.stringify(accepted)).toBe("conforms");
  expect(accepted.matched).toBe(trace.length);

  const altered = trace.map((entry, index) =>
    index === 6 ? { ...entry, state: { posted: { id: 2, "...": 0 } } } : entry,
  );

  const mismatch = conform({ ...spec, trace: altered });
  expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
  expect(mismatch.line).toBe(7);
}

it.effect("conforms through confirmation, send timeout and exact weekly retry", () =>
  Effect.gen(function* () {
    const { commits, http } = weekFixture();

    const delayed = http.pipe(
      HttpClient.transform((reply, request) =>
        request.url.endsWith("/api/dinner-groceries/commit") && commits.length === 0
          ? reply.pipe(Effect.tap(() => Effect.sleep("16 seconds")))
          : reply,
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
      const trace: Observation[] = [{ action: null, state: { phase: "editing" } }];
      yield* play.click(button("Groceries for this week"));
      yield* play.click(HtmlLocator.role("combobox", { name: "Destination list" }));
      yield* play.click(HtmlLocator.role("option", { name: "Groceries" }));
      trace.push({ action: "Choose", params: [1] });
      yield* play.click(box("Add", /^2 limes, .*December 14.*Line 1$/));
      yield* play.click(box("In pantry", /^2 limes, .*December 14.*Line 2$/));
      trace.push({ action: "Exclude" });
      yield* play.click(button("Review selection"));
      yield* play.expect(HtmlLocator.role("heading", { name: "Add to Groceries" })).toExist();
      yield* play.expect(button("Add 1 item")).toExist();
      expect(commits).toEqual([]);
      trace.push({
        action: "Prepare",
        state: { phase: "confirming", shown: { list: 1, selection: [1], "...": 0 } },
      });

      yield* play.fire(button("Add 1 item"), "click", { pointerType: "" });
      const first = commits[0];
      assert.isDefined(first);

      const observeAttempt = (attempt: typeof first) => ({
        list: attempt.listId === "groceries" ? 1 : 2,
        selection: attempt.selectedIds.map((id) =>
          id === firstLime ? 1 : id === secondLime ? 2 : 0,
        ),
        id: attempt.requestId === first.requestId ? 1 : 2,
        "...": 0,
      });

      expect(first.selectedIds).toEqual([firstLime]);
      expect(first.pantryExcludedIds).toEqual([secondLime]);
      trace.push({ action: "Send", state: { posted: observeAttempt(first) } });
      yield* TestClock.adjust("15 seconds");
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(/Couldn’t confirm/);
      trace.push({ action: "Timeout", state: { phase: "unconfirmed" } });
      yield* play.click(button("Retry add"));
      const retry = commits[1];
      assert.isDefined(retry);
      expect(retry).toEqual(first);
      trace.push({ action: "Retry", state: { posted: observeAttempt(retry) } });
      yield* play.expect(HtmlLocator.role("status")).toHaveText("1 item added to Groceries.");
      trace.push({ action: "Receive", state: { result: "receipt" } });

      yield* Effect.promise(() => checkTrace(trace));
    }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, delayed)));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("closes an unconfirmed review before the admitted server request finishes", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { commits, http } = weekFixture();
      const scope = yield* Effect.scope;

      const delayed = http.pipe(
        HttpClient.transform((reply, request) =>
          request.url.endsWith("/api/dinner-groceries/commit")
            ? reply.pipe(
                Effect.delay("16 seconds"),
                Effect.forkIn(scope, { startImmediately: true }),
                Effect.andThen(Effect.never),
              )
            : reply,
        ),
      );

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
        yield* play.click(button("Groceries for this week"));
        yield* play.click(HtmlLocator.role("combobox", { name: "Destination list" }));
        yield* play.click(HtmlLocator.role("option", { name: "Groceries" }));
        yield* play.click(box("Add", /^2 limes, .*December 14.*Line 1$/));
        yield* play.click(button("Review selection"));
        yield* play.fire(button("Add 1 item"), "click", { pointerType: "" });

        yield* TestClock.adjust("15 seconds");
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/Items may already be there/);
        expect(commits).toEqual([]);
        yield* play.click(button("Close without confirming"));
        yield* play.expect(HtmlLocator.role("dialog")).toBeAbsent();

        yield* TestClock.adjust("1 second");
        expect(commits).toHaveLength(1);
        expect(commits[0]?.selectedIds).toEqual([firstLime]);
        yield* play.expect(HtmlLocator.role("status")).toBeAbsent();
        yield* play.click(button("Groceries for this week"));
        yield* play.expect(button("Retry add")).toBeAbsent();
        expect(commits).toHaveLength(1);
      }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, delayed)));
    }).pipe(Effect.provide(TestHost.layer())),
  ),
);
