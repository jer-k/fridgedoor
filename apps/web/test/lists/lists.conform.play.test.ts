import { assert, expect, it } from "@effect/vitest";
import { AddListItems, ListItem } from "@fridgedoor/domain/lists";
import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { Router } from "effect/ui";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import { conform, init, type Observation } from "everystate";
import { readFileSync } from "node:fs";
import {
  ListTemplatesDialog,
  ListTemplatesMessage,
} from "../../src/lists/list-templates-dialog.ts";
import { SharedListPanel, SharedListPanelMessage } from "../../src/lists/shared-list-panel.ts";
import { ListsPage } from "../../src/pages/lists.ts";
import { AppRoute } from "../../src/routes.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const radio = (name: string) => HtmlLocator.role("radio", { name });

const box = (name: string) => HtmlLocator.role("textbox", { name });

const addInput = box("Add items");

const groceries = { id: "a", name: "Groceries", version: "1" };

const errands = { id: "b", name: "Errands", version: "1" };

const template = { id: "template", name: "Weekly", version: "1" };

const item = { id: "milk", text: "Milk", checked: false, version: "1" };

const panelProps = {
  listId: groceries.id,
  availableIds: ["a", "b"],
  implicitSelection: false,
  creating: false,
};

const decodeAdd = Schema.decodeUnknownSync(Schema.fromJsonString(AddListItems));

const decodeToggle = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      text: ListItem.fields.text,
      checked: Schema.Boolean,
      version: ListItem.fields.version,
    }),
  ),
);

function transport() {
  const writes: { path: string; method: string; body: string }[] = [];

  const state = {
    drop: true,
    lostReads: false,
    toggled: false,
    revision: "1",
    grouped: false,
    hideTemplate: false,
  };

  const client = HttpClient.make((request, url) =>
    Effect.gen(function* () {
      const path = url.pathname;

      const json = (value: Schema.Json, status = 200) =>
        HttpClientResponse.fromWeb(request, Response.json(value, { status }));

      if (request.method === "GET") {
        if (path === "/api/changes") return yield* Effect.never;

        if (path === "/api/lists") return json([groceries, errands]);

        if (path === "/api/list-templates") return json(state.hideTemplate ? [] : [template]);

        if (path === "/api/list-templates/template") return json({ ...template, items: ["Milk"] });
        const list = path.split("/")[3] === errands.id ? errands : groceries;
        const entry = { ...item, checked: state.toggled, version: state.revision };

        if (path.endsWith("/grouped")) {
          if (state.lostReads) return json({}, 503);

          return json({
            ...list,
            aislesVersion: "catalog",
            unassigned: state.grouped
              ? []
              : [{ ...entry, assignmentVersion: "initial", aisleId: null }],
            aisles: [
              {
                id: "cold",
                name: "Cold",
                version: "aisle",
                items: state.grouped
                  ? [{ ...entry, assignmentVersion: "placed", aisleId: "cold" }]
                  : [],
              },
            ],
          });
        }

        return json({ ...list, items: [entry] });
      }

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? new TextDecoder().decode(request.body.body)
        : "";

      writes.push({ path: path + url.search, method: request.method, body });

      if (state.drop) return yield* Effect.never;

      if (path.endsWith("/batch")) {
        return json({ added: decodeAdd(body).items.map(({ id }) => id), skipped: [] });
      }

      if (path.endsWith("/items/milk")) {
        const payload = decodeToggle(body);

        if (payload.version !== state.revision)
          return json(Schema.encodeSync(Conflict)(new Conflict({ id: item.id })), 409);
        state.toggled = payload.checked;

        return json({ ...item, ...payload });
      }

      if (path.endsWith("/aisles"))
        return json({ id: "new-aisle", name: "Bakery", version: "2" }, 201);

      if (path === "/api/list-templates") return json({ ...template, items: ["Milk"] }, 201);

      if (request.method === "DELETE")
        return json(Schema.encodeSync(NotFound)(new NotFound({ id: template.id })), 404);

      return json({ id: "new-list", name: "Camping", version: "2" }, 201);
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  const written = (index: number) => {
    const write = writes[index];
    assert.isDefined(write);

    return write;
  };

  return { state, writes, written, layer: Layer.succeed(HttpClient.HttpClient, client) };
}

it.effect(
  "conforms to an add retry after switching lists and a live read while the reply is lost",
  () => {
    const http = transport();

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SharedListPanel, panelProps);
      const trace: Observation[] = [{ state: { selected: "a", phase: "idle" } }];
      const ids: string[] = [];

      const wire = (index: number) => {
        const write = http.written(index);
        const batch = decodeAdd(write.body);

        if (!ids.includes(batch.requestId)) ids.push(batch.requestId);
        expect(batch.items.map(({ id }) => id)).toEqual([`${batch.requestId}-0`]);

        return {
          kind: "add",
          target: write.path.split("/")[3] ?? "",
          payload: batch.items.map(({ text }) => text).join("\n"),
          id: ids.indexOf(batch.requestId) + 1,
        };
      };

      yield* play.type(addInput, "tea");
      trace.push({ action: "Type", params: ["tea"] });
      yield* play.click(button("Add items"));
      trace.push({ action: "Send", params: ["add", "tea"], state: { sent: wire(0) } });

      play.root.setProps({ ...panelProps, listId: "b" });
      yield* play.expect(addInput).toHaveValue("");
      trace.push({ action: "Switch", params: ["b"] });
      yield* play.type(addInput, "bread");
      trace.push({ action: "Type", params: ["bread"] });
      yield* TestClock.adjust("8 seconds");
      trace.push({ action: "Lose" });
      yield* play.expect(addInput).toHaveValue("bread");
      http.state.revision = "2";
      play.root.send(SharedListPanelMessage.ClickedRefresh());
      yield* TestHost.settle;
      trace.push({ action: "Refresh", params: ["b"] });

      play.root.setProps(panelProps);
      trace.push({ action: "Switch", params: ["a"] });
      yield* play.expect(addInput).toHaveValue("tea");
      http.state.drop = false;
      yield* play.click(button("Retry add"));
      trace.push({ action: "Retry", state: { sent: wire(1) } });
      expect(http.written(1)).toEqual(http.written(0));
      yield* play.expect(addInput).toHaveValue("");
      trace.push({ action: "Finish", params: [true] });
      play.root.setProps({ ...panelProps, listId: "b" });
      yield* play.expect(addInput).toHaveValue("bread");

      if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
      yield* Effect.promise(async () => {
        await init();
        const root = "SharedListDrafts";
        const dir = new URL("../../../../.agents/skills/verify-shared-lists/", import.meta.url);

        const spec = {
          root,
          modules: { [root]: readFileSync(new URL(`${root}.tla`, dir), "utf8") },
          config: readFileSync(new URL("Drafts.cfg", dir), "utf8"),
        };

        const result = conform({ ...spec, trace });
        expect(result.status, JSON.stringify({ result, trace })).toBe("conforms");
        expect(result.matched).toBe(trace.length);
        const line = trace.findIndex(({ action }) => action === "Retry") + 1;

        const changed = trace.map((row, index) =>
          index === line - 1 ? { ...row, state: { sent: { ...wire(1), target: "b" } } } : row,
        );

        const mismatch = conform({ ...spec, trace: changed });
        expect(mismatch.status, JSON.stringify(mismatch)).toBe("mismatch");
        expect(mismatch.line).toBe(line);
      });
    }).pipe(Effect.provide([http.layer, TestHost.layer()]));
  },
);

it.effect("keeps an uncertain aisle draft scoped to its original list", () => {
  const http = transport();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(SharedListPanel, panelProps);
    yield* play.click(radio("By aisle"));

    for (const name of ["Manage aisles", "Add aisle"]) {
      yield* play.click(button("List actions"));
      yield* play.click(HtmlLocator.role("menuitem", { name }));
    }

    yield* play.type(box("Aisle name"), "Bakery");
    yield* play.click(button("List actions"));

    for (const name of ["Add aisle", "Done managing aisles"]) {
      yield* play
        .expect(HtmlLocator.role("menuitem", { name }))
        .toHaveAttribute("aria-disabled", "true");
    }

    yield* play.click(button("List actions"));
    yield* play.click(button("Create aisle"));
    http.state.lostReads = true;
    play.root.setProps({ ...panelProps, listId: "b" });
    yield* TestClock.adjust("8 seconds");
    yield* play.expect(box("Aisle name")).toBeAbsent();
    http.state.lostReads = false;
    play.root.setProps(panelProps);
    yield* play.expect(box("Aisle name")).toHaveValue("Bakery");
    http.state.drop = false;
    yield* play.click(button("Retry adding aisle"));
    expect(http.written(1)).toEqual(http.written(0));
    expect(http.written(1).path).toBe("/api/lists/a/aisles");
  }).pipe(Effect.provide([http.layer, TestHost.layer()]));
});

it.effect(
  "retries a new list unchanged after selection changes and discards without writing",
  () => {
    const http = transport();

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(ListsPage, { route: AppRoute.Lists() });
      yield* play.click(button("New list"));
      yield* play.type(box("List name"), "Camping");
      yield* play.click(button("Create list"));
      play.root.setProps({ route: AppRoute.Lists({ search: { list: "b" } }) });
      yield* TestClock.adjust("8 seconds");
      yield* play.click(button("Retry creation"));
      expect(http.written(1)).toEqual(http.written(0));
      expect(http.written(1).path).toBe("/api/lists");
      yield* TestClock.adjust("8 seconds");
      yield* play.click(button("Discard draft"));
      yield* play.expect(button("New list")).toExist();
      yield* play.expect(Locator.attr("data-prevent-idle", "")).toBeAbsent();
      expect(http.writes).toHaveLength(2);
    }).pipe(
      Effect.provide([
        http.layer,
        TestHost.layer(),
        Router.memory({ routes: AppRoute, url: "/lists" }),
      ]),
    );
  },
);

it.effect("retries saving a template against the original source or closes explicitly", () => {
  const http = transport();

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ListTemplatesDialog, { source: groceries });
    play.root.send(ListTemplatesMessage.OpenedTemplates());
    yield* TestHost.settle;
    yield* play.click(button("Save as template"));
    yield* play.type(box("Template name"), "Market");
    yield* play.click(button("Save template"));
    play.root.setProps({ source: errands });
    yield* TestClock.adjust("8 seconds");
    yield* play.click(button("Retry"));
    expect(http.written(1)).toEqual(http.written(0));
    expect(http.written(0).body).toContain('"sourceListId":"a"');
    yield* TestClock.adjust("8 seconds");
    yield* play.click(button("Close without confirming"));
    yield* play.expect(button("Retry")).toBeAbsent();
    expect(http.writes).toHaveLength(2);
  }).pipe(Effect.provide([http.layer, TestHost.layer()]));
});

it.effect(
  "checks the rendered item and keeps pending slots local through moves and late commits",
  () => {
    const http = transport();

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(SharedListPanel, panelProps);
      const milk = HtmlLocator.role("checkbox", { name: "Milk" });
      yield* play.click(milk);
      expect(decodeToggle(http.written(0).body)).toEqual({
        text: "Milk",
        checked: true,
        version: "1",
      });
      yield* play.expect(milk).toHaveAttribute("aria-disabled", "true");
      play.root.setProps({ ...panelProps, listId: "b" });
      yield* play.expect(Locator.and(milk, Locator.not(Locator.attr("aria-disabled")))).toExist();
      play.root.setProps(panelProps);
      http.state.grouped = true;
      yield* play.click(radio("By aisle"));
      yield* play.expect(milk).toHaveAttribute("aria-disabled", "true");
      yield* TestClock.adjust("8 seconds");
      yield* play
        .expect(Locator.text("Couldn’t confirm the item change.", { exact: false }))
        .toExist();
      yield* play.expect(Locator.and(milk, Locator.not(Locator.attr("aria-disabled")))).toExist();

      http.state.toggled = true;
      http.state.revision = "2";
      http.state.drop = false;
      yield* play.click(radio("List"));
      yield* play.click(radio("By aisle"));
      yield* play.expect(milk).toHaveAttribute("aria-checked", "true");
      yield* play.click(milk);
      expect(http.written(1).path).toBe("/api/lists/a/items/milk");
      expect(decodeToggle(http.written(1).body)).toEqual({
        text: "Milk",
        checked: false,
        version: "2",
      });
      yield* play.expect(Locator.and(milk, Locator.not(Locator.attr("aria-disabled")))).toExist();

      const displayed = { ...item, version: "2" };
      http.state.revision = "3";
      play.root.send(SharedListPanelMessage.ClickedRefresh());
      yield* TestHost.settle;
      play.root.send(SharedListPanelMessage.ClickedItem({ listId: "a", item: displayed }));
      yield* play
        .expect(Locator.text("This item changed on another device.", { exact: false }))
        .toExist();
      expect(decodeToggle(http.written(2).body).version).toBe(displayed.version);
    }).pipe(Effect.provide([http.layer, TestHost.layer()]));
  },
);

it.effect("retries a copy and a delete with the original template inputs", () => {
  const http = transport();
  const picker = HtmlLocator.role("combobox", { name: "Template" });
  const option = HtmlLocator.role("option", { name: template.name });

  return Effect.gen(function* () {
    const play = yield* HtmlPlay.make(ListTemplatesDialog, { source: groceries });
    play.root.send(ListTemplatesMessage.OpenedTemplates());
    yield* TestHost.settle;
    yield* play.click(picker);
    yield* play.click(option);
    yield* play.type(box("New list name"), "Camping");
    yield* play.click(button("Create list from template"));
    play.root.setProps({ source: errands });
    http.state.hideTemplate = true;
    yield* TestClock.adjust("8 seconds");
    yield* play.click(button("Retry"));
    expect(http.written(1)).toEqual(http.written(0));
    expect(http.written(1).path).toBe("/api/list-templates/template/instantiate");
    yield* TestClock.adjust("8 seconds");
    yield* play.click(button("Close without confirming"));

    http.state.hideTemplate = false;
    play.root.send(ListTemplatesMessage.OpenedTemplates());
    yield* TestHost.settle;
    yield* play.click(picker);
    yield* play.click(option);
    yield* play.click(button("Delete template"));
    yield* play.click(button("Confirm delete"));
    yield* TestClock.adjust("8 seconds");
    http.state.drop = false;
    yield* play.click(button("Retry"));
    expect(http.written(3)).toEqual(http.written(2));
    expect(http.written(3)).toEqual({
      method: "DELETE",
      path: "/api/list-templates/template?version=1",
      body: "",
    });
    yield* play.expect(Locator.text("Template removed.")).toExist();
  }).pipe(Effect.provide([http.layer, TestHost.layer()]));
});
