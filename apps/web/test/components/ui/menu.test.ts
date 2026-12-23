// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { MenuExample } from "./menu.cases.ts";

const settle = Effect.gen(function* () {
  yield* Effect.promise(() => setImmediate());
  yield* Effect.promise(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  yield* Effect.promise(() => setImmediate());
});

const mount = (kind: "plain" | "remove") =>
  Effect.gen(function* () {
    const root = document.createElement("div");

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));
    yield* BrowserHost.mountEffect(MenuExample, { kind }, root, { head: false }).pipe(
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

    const trigger = (name: string) => find("[aria-haspopup='menu']", `More for ${name}`);
    const item = (name: string) => find("[role='menuitem']", name);

    const key = (key: string) =>
      Effect.gen(function* () {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
        );
        yield* settle;
      });

    const openByKey = (name: string) =>
      Effect.gen(function* () {
        trigger(name).focus();
        yield* key("ArrowDown");
      });

    const sent = () => root.querySelector("output")?.textContent;

    return { trigger, item, key, openByKey, sent };
  });

describe("Menu focus", () => {
  for (const key of ["Escape", "Tab"]) {
    it.effect(`goes to the first action, then back to the trigger on ${key}`, () =>
      Effect.gen(function* () {
        const menu = yield* mount("plain");

        yield* menu.openByKey("Chore");
        expect(document.activeElement).toBe(menu.item("Edit"));
        yield* menu.key(key);
        expect(document.activeElement).toBe(menu.trigger("Chore"));
        expect(menu.sent()).toBe("Sent: closed");
      }),
    );
  }

  it.effect("returns to the trigger after an action", () =>
    Effect.gen(function* () {
      const menu = yield* mount("plain");

      yield* menu.openByKey("Chore");
      yield* menu.key("Enter");
      expect(document.activeElement).toBe(menu.trigger("Chore"));
      expect(menu.sent()).toBe("Sent: Edit, closed");
    }),
  );

  it.effect("moves to the next row when an action removes its own", () =>
    Effect.gen(function* () {
      const menu = yield* mount("remove");

      yield* menu.openByKey("Feed the cat");
      yield* menu.key("End");
      yield* menu.key("Enter");
      expect(menu.sent()).toBe("Sent: Delete, closed");
      expect(document.activeElement).toBe(menu.trigger("Set the table"));
    }),
  );
});
