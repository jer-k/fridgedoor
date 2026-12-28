import { assert, expect, it } from "@effect/vitest";
import { Effect, Layer } from "effect";
import { HttpClient } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { WeeklyGroceries, WeeklyGroceriesMessage } from "../../src/meals/weekly-groceries.ts";
import {
  firstLime,
  secondLime,
  soupLime,
  weekFixture,
  weekProps,
} from "./weekly-groceries.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const open = button("Groceries for this week");

const list = HtmlLocator.role("combobox", { name: "Destination list" });

const option = HtmlLocator.role("option", { name: "Groceries" });

const box = (choice: "Add" | "In pantry", line: RegExp) =>
  HtmlLocator.role("checkbox", { name: choice }).pipe(
    Locator.inside(HtmlLocator.role("group", { name: line })),
  );

const first = box("Add", /^2 limes, .*December 14.*Line 1$/);

const secondPantry = box("In pantry", /^2 limes, .*December 14.*Line 2$/);

const soup = box("Add", /^2 limes, .*December 17.*Line 1$/);

it.effect("closes a fresh week, keeps pantry choices on request and resets them on discard", () =>
  Effect.gen(function* () {
    const { commits, http } = weekFixture();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
      const close = button("Close");
      const question = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

      yield* play.click(open);
      yield* play.click(close);
      yield* play.expect(question).toBeAbsent();
      yield* play.expect(list).toBeAbsent();

      yield* play.click(open);
      yield* play.click(list);
      yield* play.click(option);
      yield* play.click(secondPantry);
      yield* play.click(close);
      yield* play.expect(question).toExist();
      yield* play.click(button("Keep editing"));
      yield* play.expect(secondPantry).toBeChecked();
      yield* play.click(close);
      yield* play.click(button("Discard"));
      yield* play.expect(list).toBeAbsent();

      yield* play.click(open);
      yield* play.expect(secondPantry).toBeAbsent();
      yield* play.click(list);
      yield* play.click(option);
      yield* play.expect(secondPantry).toBeChecked(false);
      expect(commits).toEqual([]);
    }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, http)));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "sends two dated occurrences despite active matches and retries the identical request",
  () =>
    Effect.gen(function* () {
      const { state, commits, reviews, http } = weekFixture();
      state.loseResponse = true;

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
        yield* play.click(open);
        yield* play.click(list);
        yield* play.click(option);
        yield* play.click(first);
        yield* play.click(secondPantry);
        yield* play.click(soup);
        yield* play.click(button("Review selection"));
        yield* play.expect(HtmlLocator.role("heading", { name: "Add to Groceries" })).toExist();
        expect(commits).toEqual([]);
        expect(
          reviews.some(({ pantryExcludedIds }) => pantryExcludedIds.includes(secondLime)),
        ).toBe(true);

        yield* play.fire(button("Add 2 items"), "click", { pointerType: "" });
        yield* play.expect(HtmlLocator.role("alert")).toHaveText(/Couldn’t confirm/);
        const sent = commits[0];
        assert.isDefined(sent);
        expect(sent.selectedIds).toEqual([firstLime, soupLime]);
        expect(sent.pantryExcludedIds).toEqual([secondLime]);
        expect(sent.reviewVersion).toBe("b".repeat(64));

        state.snapshot = { ...state.snapshot, reviewVersion: "c".repeat(64), ingredients: [] };
        yield* play.click(button("Retry add"));
        expect(commits).toEqual([sent, sent]);
        play.root.send(WeeklyGroceriesMessage.ChangedConnectivity({ online: false }));
        yield* play.expect(HtmlLocator.role("status")).toHaveText("2 items added to Groceries.");
        yield* play.expect(Locator.text("Reconnect to continue")).toBeAbsent();
      }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, http)));
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("requires a fresh selection after a commit conflict reorders a recipe", () =>
  Effect.gen(function* () {
    const { state, commits, http } = weekFixture();
    const newMealVersion = "00000000-0000-4000-8000-000000000003";
    const newId = `2026-12-14-${newMealVersion}-1`;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
      yield* play.click(open);
      yield* play.click(list);
      yield* play.click(option);
      yield* play.click(first);
      yield* play.click(secondPantry);
      yield* play.click(soup);
      yield* play.click(button("Review selection"));

      state.reject = true;
      state.snapshot = {
        ...state.snapshot,
        reviewVersion: "d".repeat(64),
        ingredients: state.snapshot.ingredients.map((group) => ({
          ...group,
          sources: group.sources.map((source) =>
            source.date === weekProps.start
              ? { ...source, id: `2026-12-14-${newMealVersion}-${source.line}` }
              : source,
          ),
        })),
      };

      yield* play.fire(button("Add 2 items"), "click", { pointerType: "" });
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(/destination changed/);
      yield* play.click(button("Load latest review"));
      yield* play.expect(HtmlLocator.role("status")).toHaveText(/2 choices cleared/);
      yield* play.click(button("Review selection"));
      yield* play.expect(button("Add 1 item")).toExist();
      expect(commits).toHaveLength(1);

      yield* play.click(button("Back to ingredients"));
      yield* play.click(first);
      yield* play.click(button("Review selection"));
      state.reject = false;
      yield* play.fire(button("Add 2 items"), "click", { pointerType: "" });
      expect(commits[1]?.selectedIds).toEqual([newId, soupLime]);
      expect(commits[1]?.pantryExcludedIds).toEqual([]);
      expect(commits[1]?.requestId).not.toBe(commits[0]?.requestId);
    }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, http)));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "keeps a failed selection check actionable after a good read and guards rapid confirmation",
  () =>
    Effect.gen(function* () {
      const { state, commits, http } = weekFixture();
      const selection = button("Review selection");
      const retry = button("Try again to review the selection");
      const add = button("Add 1 item");
      const alert = HtmlLocator.role("alert");
      const dialog = HtmlLocator.role("dialog", { name: /weekly groceries/i });

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
        yield* play.click(open);
        yield* play.click(list);
        yield* play.click(option);
        yield* play.click(first);
        yield* play.click(secondPantry);

        state.failPantryReview = true;
        yield* play.click(selection);
        yield* play.expect(alert).toHaveText(/Couldn’t check your selection/);
        yield* play.expect(retry).toBeFocused();
        yield* play.expect(retry).toBeDisabled(false);
        expect(commits).toHaveLength(0);

        state.failPantryReview = false;
        state.loseResponse = true;
        yield* play.click(retry);
        yield* play.expect(add).toBeDisabled(false);
        play.root.send(WeeklyGroceriesMessage.RepeatedPress());
        yield* play
          .expect(Locator.text("Review the selected lines, then press Add again."))
          .toExist();
        expect(commits).toHaveLength(0);
        yield* play.fire(add, "click", { pointerType: "" });
        yield* play.expect(alert).toHaveText(/Items may already be there/);
        yield* play.click(button("Close without confirming"));
        yield* play.expect(dialog).toBeAbsent();

        yield* play.click(open);
        yield* play.click(list);
        yield* play.click(option);
        yield* play.expect(button("Retry add")).toBeAbsent();
        yield* play.expect(selection).toHaveAttribute("aria-disabled", "true");
        expect(commits).toHaveLength(1);
        expect(commits[0]?.selectedIds).toEqual([firstLime]);
        expect(commits[0]?.pantryExcludedIds).toEqual([secondLime]);
      }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, http)));
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("declines a pantry review from a different list snapshot before confirming", () =>
  Effect.gen(function* () {
    const { state, commits, reviews, http } = weekFixture();
    const baseline = state.snapshot;

    const changes = http.pipe(
      HttpClient.transform((reply, request) =>
        request.url.endsWith("/api/dinner-groceries/review")
          ? reply.pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  if (reviews.at(-1)?.pantryExcludedIds.length) state.snapshot = baseline;
                }),
              ),
            )
          : reply,
      ),
    );

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(WeeklyGroceries, weekProps);
      yield* play.click(open);
      yield* play.click(list);
      yield* play.click(option);
      yield* play.click(first);
      yield* play.click(secondPantry);

      state.snapshot = {
        ...baseline,
        reviewVersion: "c".repeat(64),
        ingredients: baseline.ingredients.map((group) =>
          group.text === "2 limes"
            ? { ...group, activeMatchCount: group.activeMatchCount + 1 }
            : group,
        ),
      };

      yield* play.click(button("Review selection"));
      yield* play.expect(HtmlLocator.role("alert")).toHaveText(/destination changed/);
      yield* play.expect(button("Add 1 item")).toBeAbsent();
      expect(reviews.some(({ pantryExcludedIds }) => pantryExcludedIds.includes(secondLime))).toBe(
        true,
      );
      expect(commits).toEqual([]);
    }).pipe(Effect.provide(Layer.succeed(HttpClient.HttpClient, changes)));
  }).pipe(Effect.provide(TestHost.layer())),
);
