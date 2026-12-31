// @vitest-environment happy-dom
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { BrowserHost } from "effect/ui/html";
import { HtmlLocator } from "effect/ui/html/testing";
import { ConfirmDialogExample, confirmDialogExamples } from "./confirm-dialog.cases.ts";

const mount = (kind: keyof typeof confirmDialogExamples) =>
  Effect.gen(function* () {
    const container = document.createElement("div");
    document.body.append(container);
    yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));
    yield* BrowserHost.mountEffect(
      ConfirmDialogExample,
      confirmDialogExamples[kind].props,
      container,
      { head: false },
    );

    const button = (name: string, within: Element = container) =>
      HtmlLocator.getByRole(within, "button", { name, hidden: true });

    const counts = () => container.querySelector("output")?.textContent;

    return { container, button, counts };
  });

const asked = () => document.querySelector('[role="alertdialog"]');

const questions = () => document.querySelectorAll('[role="alertdialog"]').length;

const poll = <A>(read: () => A, expected: A) =>
  Effect.promise(() => expect.poll(read).toBe(expected));

const open = (trigger: () => Element) =>
  Effect.gen(function* () {
    const element = trigger();

    if (!(element instanceof HTMLElement)) return yield* Effect.die("The trigger is not drawn");

    element.focus();
    element.click();
    yield* poll(() => document.activeElement?.textContent, "Cancel");
  });

const escape = () =>
  document.activeElement?.dispatchEvent(
    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
  );

const press = (element: Element) => {
  const at = { bubbles: true, pointerId: 1, pointerType: "mouse", button: 0, isPrimary: true };
  element.dispatchEvent(new PointerEvent("pointerdown", at));
  element.dispatchEvent(new PointerEvent("pointerup", at));
  element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
};

const text = (id: string | null | undefined) => document.getElementById(id ?? "")?.textContent;

describe("ConfirmDialog with the real kit", () => {
  it.effect("is an alert dialog, named and described, that starts on Cancel", () =>
    Effect.gen(function* () {
      const { button } = yield* mount("delete");

      yield* open(() => button("Delete recipe"));

      expect(text(asked()?.getAttribute("aria-labelledby"))).toBe("Delete this recipe?");
      expect(text(asked()?.getAttribute("aria-describedby"))).toBe(
        "“Tacos” leaves the recipe box. Dinners already planned keep their name.",
      );
    }),
  );

  it.effect("sends one cancel each for Cancel and Escape, and returns focus", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("delete");
      const trigger = () => button("Delete recipe");

      yield* open(trigger);
      button("Cancel", asked()!).click();
      yield* poll(counts, "Confirmed: 0, cancelled: 1");
      yield* poll(() => document.activeElement === trigger(), true);

      yield* open(trigger);
      escape();
      yield* poll(counts, "Confirmed: 0, cancelled: 2");
      yield* poll(() => document.activeElement === trigger(), true);
    }),
  );

  it.effect("cancels once on an outside press and returns focus without confirming", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("delete");
      const trigger = () => button("Delete recipe");

      yield* open(trigger);
      press(asked()!.parentElement!);
      yield* poll(counts, "Confirmed: 0, cancelled: 1");
      yield* poll(questions, 0);
      yield* poll(() => document.activeElement === trigger(), true);
    }),
  );

  it.effect("sends one confirm", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("primary");

      yield* open(() => button("Start a new week"));
      button("Start new week", asked()!).click();
      yield* poll(counts, "Confirmed: 1, cancelled: 0");
      yield* poll(questions, 0);
    }),
  );

  it.effect("sends neither a second confirm nor a cancel while pending", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("pending");

      yield* open(() => button("Remove calendar"));
      const confirm = button("Remove calendar", asked()!);
      confirm.click();
      yield* poll(() => confirm.getAttribute("aria-busy"), "true");
      expect(button("Cancel", asked()!).hasAttribute("disabled")).toBe(true);
      confirm.click();
      button("Cancel", asked()!).click();
      press(asked()!.parentElement!);
      escape();
      asked()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(counts()).toBe("Confirmed: 1, cancelled: 0");
      expect(questions()).toBe(1);

      yield* TestClock.adjust("2 seconds");
      yield* poll(questions, 0);
    }),
  );

  it.effect("announces a failure, lets the person retry and then cancel", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("failing");
      const alert = () => asked()?.querySelector('[role="alert"]')?.textContent;
      const failed = "Couldn’t remove this member. Check the connection and try again.";

      yield* open(() => button("Remove member"));
      expect(alert()).toBe("");

      for (const attempt of [1, 2]) {
        button("Remove member", asked()!).click();
        yield* poll(alert, "");
        yield* TestClock.adjust("2 seconds");
        yield* poll(() => alert()?.includes(failed), true);
        expect(counts()).toBe(`Confirmed: ${attempt}, cancelled: 0`);
      }

      button("Cancel", asked()!).click();
      yield* poll(counts, "Confirmed: 2, cancelled: 1");
    }),
  );

  it.effect("closes only the question on top of a Dialog", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("nested");
      const editor = () => document.querySelector('[role="dialog"]');

      button("Edit recipe").click();
      yield* poll(() => editor() !== null, true);
      const trigger = () => button("Delete recipe", editor()!);

      yield* open(trigger);
      escape();
      yield* poll(counts, "Confirmed: 0, cancelled: 1");
      yield* poll(questions, 0);
      expect(editor()).not.toBeNull();
      yield* poll(() => document.activeElement === trigger(), true);
    }),
  );

  it.effect("keeps focus off the body when its trigger's row is deleted", () =>
    Effect.gen(function* () {
      const { button, counts } = yield* mount("vanishing");

      yield* open(() => button("Remove Tacos"));
      button("Remove recipe", asked()!).click();
      yield* poll(counts, "Confirmed: 1, cancelled: 0");
      yield* poll(questions, 0);
      yield* poll(() => document.activeElement?.contains(button("Remove Mushroom risotto")), true);
      yield* poll(() => document.activeElement === document.body, false);
    }),
  );
});
