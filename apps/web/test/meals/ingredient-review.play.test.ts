import { assert, expect, it } from "@effect/vitest";
import { Conflict } from "@fridgedoor/domain/shared";
import type { Meal } from "@fridgedoor/domain/dinners";
import { AddListItems, type SharedList, type SharedListDetail } from "@fridgedoor/domain/lists";
import { Effect, Layer, Predicate, Queue, Schema, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { IngredientReview, IngredientReviewEvents } from "../../src/meals/ingredient-review.ts";

const meal: Meal = {
  id: "tacos",
  version: "00000000-0000-4000-8000-000000000001",
  name: "Bean tacos",
  ingredients: [
    "1 can beans",
    "3 limes",
    "4 limes",
    "4 limes",
    "6 tortillas",
    "3 Limes",
    " 3 limes",
  ],
};

const groceries: SharedList = { id: "groceries", name: "Groceries", version: "g1" };

const market: SharedList = { id: "market", name: "Market", version: "m1" };

const groceriesDetail: typeof SharedListDetail.Type = {
  ...groceries,
  items: [
    { id: "active", text: "3 limes", checked: false, version: "i1" },
    { id: "purchased", text: "6 tortillas", checked: true, version: "i2" },
  ],
};

const decodeBatch = Schema.decodeUnknownSync(Schema.fromJsonString(AddListItems));

interface FixtureState {
  meal: Meal;
  lists: ReadonlyArray<SharedList> | null;
  groceries: typeof SharedListDetail.Type;
  batchStatus: number;
}

const fixture = Effect.fnUntraced(function* () {
  const changes = yield* Queue.unbounded<Uint8Array>();
  const calls: Array<{ path: string; payload: AddListItems }> = [];

  const state: FixtureState = {
    meal,
    lists: [groceries, market],
    groceries: groceriesDetail,
    batchStatus: 200,
  };

  const http = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      switch (url.pathname) {
        case "/api/changes": {
          const body = yield* Stream.toReadableStreamEffect(Stream.fromQueue(changes));

          return respond(new Response(body, { headers: { "content-type": "text/event-stream" } }));
        }

        case "/api/meals/tacos":
          return respond(Response.json(state.meal));
        case "/api/lists":
          return respond(
            state.lists === null ? new Response(null, { status: 503 }) : Response.json(state.lists),
          );
        case "/api/lists/groceries":
          return respond(Response.json(state.groceries));
        case "/api/lists/market":
          return respond(Response.json({ ...market, items: [] }));
        case "/api/lists/groceries/items/batch":
        case "/api/lists/market/items/batch": {
          assert.equal(request.method, "POST");
          assert(Predicate.isTagged(request.body, "Uint8Array"));
          const payload = decodeBatch(new TextDecoder().decode(request.body.body));
          calls.push({ path: url.pathname, payload });

          if (state.batchStatus === 409) {
            return respond(Response.json(new Conflict({ id: payload.requestId }), { status: 409 }));
          }

          if (state.batchStatus !== 200) {
            return respond(new Response(null, { status: state.batchStatus }));
          }

          return respond(Response.json({ added: payload.items.map(({ id }) => id), skipped: [] }));
        }

        default:
          return yield* Effect.die(`Unexpected request: ${url.pathname}`);
      }
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const changed = Queue.offer(changes, new TextEncoder().encode('data: "changed"\n\n')).pipe(
    Effect.andThen(Effect.yieldNow),
    Effect.andThen(TestHost.settle),
  );

  return { state, calls, changed, http: Layer.succeed(HttpClient.HttpClient, http) };
});

const list = HtmlLocator.role("combobox", { name: "Destination list" });

const button = (name: string | RegExp) => HtmlLocator.role("button", { name });

const checkbox = (name: string | RegExp) => HtmlLocator.role("checkbox", { name });

const review = button("Review selected ingredients");

const nthCheckbox = (name: string, index: number) =>
  Locator.make(`checkbox ${index} named ${name}`, (root) =>
    checkbox(name)
      .all(root)
      .slice(index, index + 1),
  );

const option = (name: string) => HtmlLocator.role("option", { name });

const alert = HtmlLocator.role("alert");

it.effect("closes an untouched review directly and asks before dropping a destination", () =>
  Effect.gen(function* () {
    const { calls, http } = yield* fixture();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IngredientReview, { initialMeal: meal });
      const close = button("Close");
      const question = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

      yield* play.click(close);
      yield* play.expect(question).toBeAbsent();
      expect(play.root.emitted).toEqual([IngredientReviewEvents.Closed()]);

      yield* play.click(list);
      yield* play.click(option("Groceries"));
      yield* play.click(close);
      yield* play.expect(question).toExist();
      yield* play.click(button("Keep editing"));
      yield* play.expect(list).toHaveText("Groceries");
      yield* play.click(review);
      yield* play.click(close);
      yield* play.expect(question).toExist();
      expect(play.root.emitted).toHaveLength(1);
      yield* play.click(button("Discard"));
      expect(play.root.emitted).toEqual([
        IngredientReviewEvents.Closed(),
        IngredientReviewEvents.Closed(),
      ]);
      expect(calls).toEqual([]);
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect(
  "reviews exact matches and pantry exclusions, then retries the original batch after a lost response",
  () =>
    Effect.gen(function* () {
      const { state, calls, changed, http } = yield* fixture();

      yield* Effect.gen(function* () {
        const play = yield* HtmlPlay.make(IngredientReview, { initialMeal: meal, density: "wall" });
        yield* play.click(list);
        yield* play.click(option("Groceries"));
        yield* play.expect(nthCheckbox("3 limes", 0)).toBeDisabled();
        yield* play.expect(Locator.text("Already on the list")).toExist();
        yield* play.expect(nthCheckbox("4 limes", 1)).toBeDisabled();
        yield* play.expect(Locator.text("Repeated ingredient")).toExist();
        yield* play.expect(checkbox("6 tortillas")).toBeDisabled(false);
        yield* play.click(checkbox("1 can beans"));
        yield* play.click(review);
        yield* play.expect(Locator.text("Add to Groceries")).toExist();
        expect(calls).toEqual([]);

        state.batchStatus = 503;
        yield* play.click(button("Add 4 to list"));
        yield* play.expect(alert).toHaveText(/Couldn’t confirm the add to Groceries/);
        yield* play.expect(list).toBeAbsent();
        yield* play.expect(button("Close")).toBeAbsent();
        expect(play.root.emitted).toEqual([]);
        expect(calls).toHaveLength(1);

        const first = calls[0];
        assert.isDefined(first);
        expect(first.path).toBe("/api/lists/groceries/items/batch");
        expect(first.payload.skipActiveDuplicates).toBe(true);
        expect(first.payload.items.map(({ text }) => text)).toEqual([
          "4 limes",
          "6 tortillas",
          "3 Limes",
          " 3 limes",
        ]);
        expect(new Set(first.payload.items.map(({ id }) => id)).size).toBe(4);

        state.batchStatus = 200;
        state.meal = {
          ...meal,
          version: "00000000-0000-4000-8000-000000000002",
          ingredients: ["New line"],
        };
        state.groceries = { ...groceriesDetail, name: "Food shop", version: "g2" };
        state.lists = [state.groceries, market];
        play.root.setProps({ initialMeal: { ...meal, id: "soup" } });
        yield* changed;
        yield* play.click(button("Retry add"));
        expect(calls).toEqual([first, first]);
        yield* play.expect(HtmlLocator.role("status")).toHaveText("4 added to Groceries.");
        yield* play.click(button("Done"));
        expect(play.root.emitted).toEqual([
          IngredientReviewEvents.AddedIngredients({
            listId: groceries.id,
            result: { added: first.payload.items.map(({ id }) => id), skipped: [] },
          }),
          IngredientReviewEvents.Closed(),
        ]);
      }).pipe(Effect.provide(http));
    }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("notes a repeated ingredient that is also on the list", () =>
  Effect.gen(function* () {
    const { state, http } = yield* fixture();
    state.meal = { ...meal, ingredients: ["3 limes", "3 limes"] };

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IngredientReview, {
        initialMeal: state.meal,
        density: "wall",
      });

      yield* play.click(list);
      yield* play.click(option("Groceries"));
      yield* play.expect(nthCheckbox("3 limes", 1)).toBeDisabled();
      yield* play.expect(Locator.text("Already on the list. Repeated ingredient")).toExist();
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("requires a new review after another device changes the selected list or meal", () =>
  Effect.gen(function* () {
    const { state, calls, changed, http } = yield* fixture();

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IngredientReview, { initialMeal: meal });
      yield* play.click(list);
      yield* play.click(option("Groceries"));
      yield* play.click(review);

      state.groceries = {
        ...groceriesDetail,
        items: [
          ...groceriesDetail.items,
          { id: "new", text: "4 limes", checked: false, version: "i3" },
        ],
      };
      yield* changed;
      yield* play.expect(button("Add 5 to list")).toHaveAttribute("aria-disabled", "true");
      yield* play.click(button("Back to ingredients"));
      yield* play.expect(nthCheckbox("4 limes", 0)).toBeDisabled();
      yield* play.expect(Locator.text("Already on the list")).toExist();
      yield* play.click(list);
      yield* play.click(option("Market"));
      yield* play.click(checkbox("1 can beans"));
      yield* play.click(review);
      yield* play.expect(Locator.text("Add to Market")).toExist();

      state.meal = {
        ...meal,
        version: "00000000-0000-4000-8000-000000000002",
        ingredients: ["2 cans beans"],
      };
      yield* play.click(button("Add 5 to list"));
      expect(calls).toEqual([]);
      yield* play.click(button("Load latest ingredients"));
      yield* play.expect(checkbox("2 cans beans")).toBeDisabled(false);
      yield* play.click(review);
      yield* play.click(button("Add 1 to list"));
      expect(
        calls.map(({ path, payload }) => [path, payload.items.map(({ text }) => text)]),
      ).toEqual([["/api/lists/market/items/batch", ["2 cans beans"]]]);
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("offers a retry on read failure and links to Lists when there are no destinations", () =>
  Effect.gen(function* () {
    const { state, http } = yield* fixture();
    state.lists = null;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IngredientReview, { initialMeal: meal });
      yield* play.expect(alert).toHaveText("Couldn’t load lists.");
      state.lists = [];
      yield* play.click(button("Try again to load lists"));
      yield* play
        .expect(HtmlLocator.role("link", { name: "Open Lists" }))
        .toHaveAttribute("href", "/lists");
      yield* play.expect(review).toBeAbsent();
      play.root.setProps({ initialMeal: meal, view: "by-person", density: "wall" });
      yield* play
        .expect(HtmlLocator.role("link", { name: "Open Lists" }))
        .toHaveAttribute("href", "/lists?view=by-person&density=wall");
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("explicitly closes an unconfirmed add without posting it again", () =>
  Effect.gen(function* () {
    const { state, calls, http } = yield* fixture();
    state.batchStatus = 503;
    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IngredientReview, { initialMeal: meal });
      yield* play.click(list);
      yield* play.click(option("Groceries"));
      yield* play.click(review);
      yield* play.click(button("Add 5 to list"));
      yield* play.expect(alert).toHaveText(/may already be on the list/);
      yield* play.click(button("Close without confirming"));
      expect(play.root.emitted).toEqual([IngredientReviewEvents.Closed()]);
      expect(calls).toHaveLength(1);
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);

it.effect("recovers from a typed conflict by returning to ingredient selection", () =>
  Effect.gen(function* () {
    const { state, calls, http } = yield* fixture();
    state.batchStatus = 409;

    yield* Effect.gen(function* () {
      const play = yield* HtmlPlay.make(IngredientReview, { initialMeal: meal });
      yield* play.click(list);
      yield* play.click(option("Groceries"));
      yield* play.click(review);
      yield* play.click(button("Add 5 to list"));
      yield* play.expect(alert).toHaveText(/rejected this batch/);
      yield* play.expect(list).toHaveText("Groceries");
      yield* play.expect(button("Retry add")).toBeAbsent();
      yield* play
        .expect(review.pipe(Locator.and(Locator.attr("aria-disabled", "true"))))
        .toBeAbsent();
      yield* play.expect(review).toExist();
      expect(calls).toHaveLength(1);
    }).pipe(Effect.provide(http));
  }).pipe(Effect.provide(TestHost.layer())),
);
