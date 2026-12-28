import { it } from "@effect/vitest";
import { Effect, Layer, type Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { ListsPage } from "../../src/pages/lists.ts";
import { AppRoute } from "../../src/routes.ts";

const lists = [
  { id: "a", name: "Errands", version: "1" },
  { id: "b", name: "Groceries", version: "1" },
];

const serving = (served: typeof lists) =>
  HttpClient.make((request, url) => {
    const json = (body: Schema.Json) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(body)));

    if (url.pathname === "/api/changes") return Effect.never;

    if (url.pathname === "/api/lists") return json(served);

    if (url.pathname === "/api/list-templates") return json([]);

    const list = lists.find(({ id }) => id === url.pathname.split("/")[3]) ?? lists[0];

    return url.pathname.endsWith("/grouped")
      ? json({ ...list, aislesVersion: "1", unassigned: [], aisles: [] })
      : json({ ...list, items: [] });
  }).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

const client = serving(lists);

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

const button = (name: string) => HtmlLocator.role("button", { name });

const green = Locator.attr("class", /(^| )bg-accent( |$)/u);

const primary = (name: string) => Locator.and(button(name), green);

const quiet = (name: string) => Locator.and(button(name), Locator.not(green));

it.effect("leaves only an open form's button green, and Add items otherwise", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ListsPage, open("b"));
    yield* play.expect(primary("Add items")).toExist();
    yield* play.expect(quiet("New list")).toExist();

    yield* play.click(button("New list"));
    yield* play.expect(quiet("Add items")).toExist();
    yield* play.click(button("Cancel"));
    yield* play.expect(primary("Add items")).toExist();

    yield* play.click(button("Rename list"));
    yield* play.expect(quiet("Add items")).toExist();
    yield* play.click(button("Cancel rename"));
    yield* play.expect(primary("Add items")).toExist();

    yield* play.click(HtmlLocator.role("radio", { name: "By aisle" }));
    yield* play.click(button("List actions"));
    yield* play.click(HtmlLocator.role("menuitem", { name: "Add aisle" }));
    yield* play.expect(quiet("Add items")).toExist();
    yield* play.click(button("Cancel"));
    yield* play.expect(primary("Add items")).toExist();
  }).pipe(
    Effect.provide([
      Layer.succeed(HttpClient.HttpClient, client),
      TestHost.layer(),
      Router.memory({ routes: AppRoute, url: "/lists?list=b" }),
    ]),
  ),
);

it.effect("makes New list the green button while there are no lists", () =>
  Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ListsPage, { route: AppRoute.Lists() });
    yield* play.expect(primary("New list")).toExist();
    yield* play.click(button("List actions"));
    yield* play.expect(HtmlLocator.role("menuitem", { name: "Add aisle" })).toBeAbsent();
    yield* play.click(HtmlLocator.role("menuitem", { name: "Templates" }));
    yield* play.expect(HtmlLocator.role("dialog", { name: "List templates" })).toExist();
  }).pipe(
    Effect.provide([
      Layer.succeed(HttpClient.HttpClient, serving([])),
      TestHost.layer(),
      Router.memory({ routes: AppRoute, url: "/lists" }),
    ]),
  ),
);
