import { it } from "@effect/vitest";
import { Effect, Layer, type Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { ListsPage } from "../../src/pages/lists.ts";
import { AppRoute } from "../../src/routes.ts";

const lists = [
  { id: "a", name: "Errands", version: "1" },
  { id: "b", name: "Groceries", version: "1" },
];

const client = HttpClient.make((request, url) => {
  const json = (body: Schema.Json) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(body)));

  if (url.pathname === "/api/changes") return Effect.never;

  if (url.pathname === "/api/lists") return json(lists);

  if (url.pathname === "/api/list-templates") return json([]);

  const list = lists.find(({ id }) => id === url.pathname.split("/")[3]) ?? lists[0];

  return url.pathname.endsWith("/grouped")
    ? json({ ...list, aislesVersion: "1", unassigned: [], aisles: [] })
    : json({ ...list, items: [] });
}).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

const items = HtmlLocator.role("textbox", { name: "Add items" });

const open = (list: string) => ({ route: AppRoute.Lists({ search: { list } }) });

it.effect("keeps each list's typed items through switches between lists", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ListsPage, open("b"));
    yield* play.type(items, "Oat milk");
    play.root.setProps(open("a"));
    yield* play.expect(items).toHaveValue("");
    play.root.setProps(open("b"));
    yield* play.expect(items).toHaveValue("Oat milk");
  }).pipe(
    Effect.provide([
      Layer.succeed(HttpClient.HttpClient, client),
      TestHost.layer(),
      Router.memory({ routes: AppRoute, url: "/lists?list=b" }),
    ]),
  ),
);
