import { describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing";
import { TestHost } from "effect/ui/testing";
import { DialogCases } from "./dialog.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const dialog = (name: string) => HtmlLocator.role("dialog", { name });

const status = HtmlLocator.role("status");

describe("Dialog with the real kit", () => {
  it.effect("opens from its trigger, names and describes itself, and closes", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.description);
      const trigger = button("Add dinner");

      yield* play.expect(dialog("Add dinner")).toBeAbsent();
      yield* play.click(trigger);
      yield* play.expect(dialog("Add dinner")).toHaveAttribute("aria-describedby", /.+/);
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true");
      yield* play.click(button("Cancel"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("sends one submit", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.short);

      yield* play.click(button("Rename list"));
      yield* play.click(button("Save"));
      yield* play.expect(status).toHaveText("Saved: 1, recipes: 0");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("protects an edited note and dismisses an unchanged one without asking", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.refuses);
      const editor = dialog("Edit note");
      const note = HtmlLocator.role("textbox", { name: "Note" });
      const question = HtmlLocator.role("alertdialog", { name: "Discard your changes?" });

      yield* play.click(button("Edit note"));
      yield* play.type(note, "Feed the cat before school");
      yield* play.click(button("Cancel"));
      yield* play.expect(question).toExist();
      yield* play.click(button("Keep editing"));
      yield* play.expect(question).toBeAbsent();
      yield* play.expect(note).toHaveValue("Feed the cat before school");
      yield* play.click(button("Cancel"));
      yield* play.click(button("Discard"));
      yield* play.expect(question).toBeAbsent();
      yield* play.expect(editor).toBeAbsent();
      yield* play.expect(button("Edit note")).toHaveAttribute("aria-expanded", "false");
      yield* play.click(button("Edit note"));
      yield* play.expect(question).toBeAbsent();
      yield* play.expect(note).toHaveValue("Feed the cat");
      yield* play.click(button("Cancel"));
      yield* play.expect(editor).toBeAbsent();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("submits only the inner form of a nested dialog", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.nested);

      yield* play.click(button("Edit dinner"));
      yield* play.click(button("Add recipe"));
      yield* play.click(button("Add"));
      yield* play.expect(status).toHaveText("Saved: 0, recipes: 1");
      yield* play.expect(dialog("Edit dinner")).toExist();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("puts initial focus on a read-only title and gives no form", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.readOnly);

      yield* play.click(button("Show event"));
      yield* play
        .expect(HtmlLocator.role("heading", { name: "Piano lesson" }))
        .toHaveAttributes({ tabindex: "-1", autofocus: "" });
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("can focus the title later without making it the initial focus target", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.titleRef);
      const title = HtmlLocator.role("heading", { name: "Shopping list" });

      yield* play.click(button("Show list"));
      yield* play.expect(title).toHaveAttribute("tabindex", "-1");
      yield* play.expect(title).toHaveAttribute("autofocus", false);
      yield* play.click(button("Focus title"));
      yield* play.expect(title).toBeFocused();
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("starts long text on its title", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.longText);

      yield* play.click(button("Read house rules"));
      yield* play
        .expect(HtmlLocator.role("heading", { name: "House rules" }))
        .toHaveAttributes({ tabindex: "-1", autofocus: "" });
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("opens for a trigger drawn elsewhere", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.elsewhere);
      const trigger = button("Add chore");

      yield* play.click(trigger);
      yield* play.expect(dialog("Add chore")).toExist();
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "true");
      yield* play.click(button("Cancel"));
      yield* play.expect(trigger).toHaveAttribute("aria-expanded", "false");
    }).pipe(Effect.provide(TestHost.layer())),
  );

  it.effect("keeps a form with a missing field open and marks it", () =>
    Effect.gen(function* () {
      const play = yield* HtmlPlay.fromCase(DialogCases.required);
      const field = HtmlLocator.role("textbox", { name: "Shelf name" });

      yield* play.click(button("Name a shelf"));
      yield* play.type(field, "");
      yield* play.click(button("Save"));
      yield* play.expect(field).toHaveAttribute("aria-invalid", "true");
      yield* play.expect(status).toHaveText("Saved: 0, recipes: 0");
      yield* play.type(field, "Jars");
      yield* play.click(button("Save"));
      yield* play.expect(status).toHaveText("Saved: 1, recipes: 0");
    }).pipe(Effect.provide(TestHost.layer())),
  );
});
