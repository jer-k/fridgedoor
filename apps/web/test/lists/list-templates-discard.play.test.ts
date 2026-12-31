import { expect, it } from "@effect/vitest";
import { Effect, Layer, type Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { Locator, TestHost } from "effect/ui/testing";
import {
  ListTemplatesDialog,
  ListTemplatesMessage,
} from "../../src/lists/list-templates-dialog.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const box = (name: string) => HtmlLocator.role("textbox", { name });

const asked = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

const dialog = HtmlLocator.role("dialog", { name: "List templates" });

const saving = HtmlLocator.role("dialog", { name: "Save as template" });

const templateName = box("Template name");

const listName = box("New list name");

const groceries = { id: "a", name: "Groceries", version: "1" };

const template = { id: "template", name: "Weekly", version: "1" };

function server(status: 201 | 503 | "silent") {
  const writes: Array<string> = [];

  const client = HttpClient.make((request, url) => {
    const json = (body: Schema.Json, code = 200) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(body, { status: code })));

    if (request.method === "GET") {
      return url.pathname === "/api/list-templates"
        ? json([template])
        : json({ ...template, items: ["Milk"] });
    }

    writes.push(`${request.method} ${url.pathname}`);

    return status === "silent" ? Effect.never : json({ ...template, items: ["Milk"] }, status);
  }).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return {
    writes,
    layer: Layer.merge(Layer.succeed(HttpClient.HttpClient, client), TestHost.layer()),
  };
}

/**
 * What the dialog sends for Escape and Back. It listens for them on the page,
 * which a play test doesn't have, so the browser spec covers the keys.
 */
const closeByAccident = (play: Play) =>
  Effect.gen(function* () {
    play.root.send(ListTemplatesMessage.RequestedCloseTemplates());
    yield* TestHost.settle;
  });

const showTemplates = (play: Play) =>
  Effect.gen(function* () {
    play.root.send(ListTemplatesMessage.OpenedTemplates());
    yield* TestHost.settle;
  });

const open = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(ListTemplatesDialog, { source: groceries });
  play.root.send(ListTemplatesMessage.OpenedTemplates());
  yield* TestHost.settle;

  return play;
});

type Play = Effect.Success<typeof open>;

const choose = (play: Play) =>
  Effect.gen(function* () {
    yield* play.click(HtmlLocator.role("combobox", { name: "Template" }));
    yield* play.click(HtmlLocator.role("option", { name: template.name }));
  });

it.effect("asks before an accidental close loses a template name, not an empty one", () =>
  Effect.gen(function* () {
    const play = yield* open;
    yield* play.click(button("Save as template"));
    yield* closeByAccident(play);
    yield* play.expect(asked).toBeAbsent();
    yield* play.expect(saving).toBeAbsent();

    yield* showTemplates(play);
    yield* play.click(button("Save as template"));
    yield* play.type(templateName, "   ");
    yield* closeByAccident(play);
    yield* play.expect(asked).toBeAbsent();
    yield* play.expect(saving).toBeAbsent();

    yield* showTemplates(play);
    yield* play.click(button("Save as template"));
    yield* play.type(templateName, "Sunday");
    yield* closeByAccident(play);
    yield* play.expect(asked).toExist();
    yield* play.click(button("Keep editing"));
    yield* play.expect(asked).toBeAbsent();
    yield* play.expect(templateName).toHaveValue("Sunday");
    yield* play.expect(templateName).toBeFocused();

    yield* closeByAccident(play);
    yield* play.click(button("Discard"));
    yield* play.expect(saving).toBeAbsent();

    yield* showTemplates(play);
    yield* play.click(button("Save as template"));
    yield* play.expect(templateName).toHaveValue("");
  }).pipe(Effect.provide(server(201).layer)),
);

it.effect("asks before Close loses a new list's name, not for a pick or a cleared name", () =>
  Effect.gen(function* () {
    const play = yield* open;
    yield* choose(play);
    yield* play.click(button("Close"));
    yield* play.expect(asked).toBeAbsent();
    yield* play.expect(dialog).toBeAbsent();

    yield* showTemplates(play);
    yield* choose(play);
    yield* play.type(listName, "Camping");
    yield* play.type(listName, "");
    yield* play.click(button("Close"));
    yield* play.expect(asked).toBeAbsent();
    yield* play.expect(dialog).toBeAbsent();

    yield* showTemplates(play);
    yield* choose(play);
    yield* play.type(listName, "Camping");
    yield* play.click(button("Close"));
    yield* play.expect(asked).toExist();
    yield* play.click(button("Keep editing"));
    yield* play.expect(listName).toHaveValue("Camping");
    yield* play.expect(listName).toBeFocused();

    yield* play.click(button("Close"));
    yield* play.click(button("Discard"));
    yield* play.expect(dialog).toBeAbsent();

    yield* showTemplates(play);
    yield* play.expect(listName).toHaveValue("");
  }).pipe(Effect.provide(server(201).layer)),
);

it.effect("leaves Back alone and asks nothing once the template is saved", () =>
  Effect.gen(function* () {
    const play = yield* open;
    yield* play.click(button("Save as template"));
    yield* play.type(templateName, "Sunday");
    yield* play.click(button("Back"));
    yield* play.expect(asked).toBeAbsent();

    yield* play.click(button("Save as template"));
    yield* play.expect(templateName).toHaveValue("");
    yield* play.type(templateName, "Sunday");
    yield* play.click(button("Save template"));
    yield* play.click(button("Close"));
    yield* play.expect(asked).toBeAbsent();
    yield* play.expect(dialog).toBeAbsent();
  }).pipe(Effect.provide(server(201).layer)),
);

it.effect("stays open while saving, then asks about a save it couldn't confirm", () => {
  const fake = server("silent");

  return Effect.gen(function* () {
    const play = yield* open;
    yield* play.click(button("Save as template"));
    yield* play.type(templateName, "Sunday");
    yield* play.click(button("Save template"));
    yield* closeByAccident(play);
    yield* play.expect(HtmlLocator.role("alertdialog")).toBeAbsent();
    yield* play.expect(saving).toExist();

    yield* TestClock.adjust("8 seconds");
    yield* closeByAccident(play);
    yield* play
      .expect(HtmlLocator.role("alertdialog", { name: "Close without retrying?" }))
      .toExist();
    yield* play
      .expect(
        Locator.text(
          "Your changes may already be saved. You won’t be able to retry after closing.",
        ),
      )
      .toExist();
    yield* play.click(button("Keep editing"));
    yield* play.expect(button("Retry")).toBeFocused();

    yield* closeByAccident(play);
    yield* play.click(button("Close anyway"));
    yield* play.expect(saving).toBeAbsent();

    yield* showTemplates(play);
    yield* play.expect(button("Retry")).toBeAbsent();
    expect(fake.writes).toEqual(["POST /api/list-templates"]);
  }).pipe(Effect.provide(fake.layer));
});

it.effect("has nothing to ask about an unconfirmed delete", () =>
  Effect.gen(function* () {
    const play = yield* open;
    yield* choose(play);
    yield* play.click(button("Delete template"));
    yield* play.click(button("Confirm delete"));
    yield* TestClock.adjust("8 seconds");
    yield* closeByAccident(play);
    yield* play.expect(HtmlLocator.role("alertdialog")).toBeAbsent();
    yield* play.expect(button("Retry")).toExist();
    yield* play.click(button("Close without confirming"));
  }).pipe(Effect.provide(server("silent").layer)),
);
