import {
  WeekGroceriesChanged,
  WeekGroceriesCommit,
  WeekGroceriesReviewRequest,
  type WeekGroceriesReceipt,
  type WeekGroceriesReview,
} from "@fridgedoor/domain/dinners";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Case } from "effect/ui/testing";
import { WeeklyGroceries } from "../../src/meals/weekly-groceries.ts";

export const weekProps = { start: "2026-12-14", locale: "en-US" };

const list = { id: "groceries", name: "Groceries", version: "v1" };

const tacos = { id: "tacos", name: "Bean tacos", version: "00000000-0000-4000-8000-000000000001" };

const soup = { id: "soup", name: "Lime soup", version: "00000000-0000-4000-8000-000000000002" };

export const firstLime = `2026-12-14-${tacos.version}-1`;

export const secondLime = `2026-12-14-${tacos.version}-2`;

export const soupLime = `2026-12-17-${soup.version}-1`;

const emptyDates = ["2026-12-15", "2026-12-18", "2026-12-19", "2026-12-20"];

const snapshot: WeekGroceriesReview = {
  destination: list,
  reviewVersion: "a".repeat(64),
  days: (
    [
      {
        date: "2026-12-14",
        version: tacos.version,
        dinner: {
          kind: "meal",
          mealId: tacos.id,
          name: tacos.name,
          version: tacos.version,
          ingredientCount: 3,
        },
      },
      ...emptyDates.map((date) => ({ date, version: null, dinner: null })),
      { date: "2026-12-16", version: soup.version, dinner: { kind: "text", text: "Leftovers" } },
      {
        date: "2026-12-17",
        version: soup.version,
        dinner: {
          kind: "meal",
          mealId: soup.id,
          name: soup.name,
          version: soup.version,
          ingredientCount: 1,
        },
      },
    ] satisfies WeekGroceriesReview["days"]
  ).toSorted((a, b) => a.date.localeCompare(b.date)),
  ingredients: [
    {
      text: "2 limes",
      count: 3,
      activeMatchCount: 2,
      sources: [
        { id: firstLime, date: "2026-12-14", line: 1, pantryExcluded: false },
        { id: secondLime, date: "2026-12-14", line: 2, pantryExcluded: false },
        { id: soupLime, date: "2026-12-17", line: 1, pantryExcluded: false },
      ],
    },
    {
      text: "1 can beans",
      count: 1,
      activeMatchCount: 0,
      sources: [
        { id: `2026-12-14-${tacos.version}-3`, date: "2026-12-14", line: 3, pantryExcluded: false },
      ],
    },
  ],
};

const decodeReview = Schema.decodeUnknownSync(Schema.fromJsonString(WeekGroceriesReviewRequest));

const decodeCommit = Schema.decodeUnknownSync(Schema.fromJsonString(WeekGroceriesCommit));

export function weekFixture() {
  const commits: WeekGroceriesCommit[] = [];
  const reviews: WeekGroceriesReviewRequest[] = [];
  const state = { snapshot, loseResponse: false, reject: false, failPantryReview: false };
  const receipts = new Map<string, WeekGroceriesReceipt>();

  const http = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      if (url.pathname === "/api/changes") {
        return respond(
          new Response(new ReadableStream(), {
            headers: { "content-type": "text/event-stream" },
          }),
        );
      }

      if (url.pathname === "/api/lists") return respond(Response.json([list]));

      if (Predicate.isTagged("Uint8Array")(request.body)) {
        const body = new TextDecoder().decode(request.body.body);

        if (url.pathname === "/api/dinner-groceries/review") {
          const args = decodeReview(body);
          reviews.push(args);
          const current = state.snapshot;

          if (state.failPantryReview && args.pantryExcludedIds.length > 0) {
            return respond(new Response(null, { status: 503 }));
          }

          return respond(
            Response.json({
              ...current,
              reviewVersion:
                args.pantryExcludedIds.length === 0 ? current.reviewVersion : "b".repeat(64),
              ingredients: current.ingredients.map((group) => ({
                ...group,
                sources: group.sources.map((source) => ({
                  ...source,
                  pantryExcluded: args.pantryExcludedIds.includes(source.id),
                })),
              })),
            }),
          );
        }

        if (url.pathname === "/api/dinner-groceries/commit") {
          const args = decodeCommit(body);
          commits.push(args);
          const existing = receipts.get(args.requestId);

          if (existing) return respond(Response.json(existing));

          if (state.reject) {
            return respond(
              Response.json(new WeekGroceriesChanged({ listId: list.id }), { status: 409 }),
            );
          }

          const receipt = {
            listId: args.listId,
            added: args.selectedIds.map((ingredientId, index) => ({
              ingredientId,
              itemId: `item-${index}`,
            })),
          };

          receipts.set(args.requestId, receipt);

          return respond(
            state.loseResponse ? new Response(null, { status: 503 }) : Response.json(receipt),
          );
        }
      }

      throw new Error(`Unexpected request ${url.pathname}`);
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return { commits, reviews, state, http };
}

export const WeeklyGroceriesCases = Case.make(WeeklyGroceries, {
  household: {
    props: weekProps,
    layer: Layer.sync(HttpClient.HttpClient, () => weekFixture().http),
  },
});
