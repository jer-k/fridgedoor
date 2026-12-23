// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { PopoverExample } from "./popover.cases.ts";

const settle = Effect.gen(function* () {
  yield* Effect.promise(() => setImmediate());
  yield* Effect.promise(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  yield* Effect.promise(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  yield* Effect.promise(() => setImmediate());
});

const mount = (kind: "text" | "people" | "rows") =>
  Effect.gen(function* () {
    const root = document.createElement("div");

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));
    yield* BrowserHost.mountEffect(PopoverExample, { kind }, root, { head: false }).pipe(
      Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    );
    yield* settle;

    const find = (selector: string, name: string) => {
      const match = [...root.querySelectorAll<HTMLElement>(selector)].find(
        (element) => (element.getAttribute("aria-label") ?? element.textContent) === name,
      );

      assert.isDefined(match, `Expected ${name} in ${root.textContent}`);

      return match;
    };

    const button = (name: string) => find("button", name);
    const popup = () => root.querySelector<HTMLElement>("[role='dialog']");

    const press = (element: HTMLElement) =>
      Effect.gen(function* () {
        element.focus();
        element.click();
        yield* settle;
      });

    const escape = Effect.gen(function* () {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
      yield* settle;
    });

    const sent = () => root.querySelector("output")?.textContent;

    return { root, button, popup, press, escape, sent };
  });

describe("Popover focus", () => {
  it.effect("focuses the panel itself when it holds only text, and returns on Escape", () =>
    Effect.gen(function* () {
      const view = yield* mount("text");

      yield* view.press(view.button("About bin day"));
      expect(document.activeElement).toBe(view.popup());
      yield* view.escape;
      expect(document.activeElement).toBe(view.button("About bin day"));
      expect(view.sent()).toBe("Sent: opened, closed");
    }),
  );

  it.effect("focuses the first control and returns on Escape", () =>
    Effect.gen(function* () {
      const view = yield* mount("people");

      yield* view.press(view.button("Who’s shown"));
      expect(document.activeElement?.getAttribute("role")).toBe("checkbox");
      yield* view.escape;
      expect(document.activeElement).toBe(view.button("Who’s shown"));
    }),
  );

  it.effect("moves to the next row's trigger when its row is removed", () =>
    Effect.gen(function* () {
      const view = yield* mount("rows");

      yield* view.press(view.button("About feed the cat"));
      yield* view.press(view.button("Remove"));
      expect(document.activeElement).toBe(view.button("About set the table"));
    }),
  );

  for (const way of ["its trigger", "an outside press", "focus moving out"] as const) {
    it.effect(`sends one close for ${way}`, () =>
      Effect.gen(function* () {
        const view = yield* mount("people");
        const outside = document.createElement("button");

        document.body.append(outside);
        yield* Effect.addFinalizer(() => Effect.sync(() => outside.remove()));
        yield* view.press(view.button("Who’s shown"));

        if (way === "its trigger") yield* view.press(view.button("Who’s shown"));
        else {
          if (way === "an outside press") {
            document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
            document.body.click();
          } else outside.focus();

          yield* settle;
        }

        expect(view.sent()).toBe("Sent: opened, closed");
      }),
    );
  }
});
