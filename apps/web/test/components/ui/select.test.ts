// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { SelectExample, selectExamples } from "./select.cases.ts";

const settle = Effect.gen(function* () {
  yield* Effect.promise(() => setImmediate());
  yield* Effect.promise(() => new Promise((resolve) => requestAnimationFrame(resolve)));
  yield* Effect.promise(() => setImmediate());
});

const mount = (name: keyof typeof selectExamples) =>
  Effect.gen(function* () {
    const root = document.createElement("div");

    document.body.append(root);
    yield* Effect.addFinalizer(() => Effect.sync(() => root.remove()));
    yield* BrowserHost.mountEffect(SelectExample, selectExamples[name].props, root, {
      head: false,
    }).pipe(Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")));
    yield* settle;

    const box = () => {
      const match = root.querySelector<HTMLButtonElement>("[role='combobox']");

      assert.isNotNull(match);

      return match;
    };

    const options = () => [...root.querySelectorAll<HTMLElement>("[role='option']")];

    const key = (key: string) =>
      Effect.gen(function* () {
        const target = document.activeElement;
        const init = { key, bubbles: true, cancelable: true };
        const down = new KeyboardEvent("keydown", init);

        target?.dispatchEvent(down);

        if (!down.defaultPrevented && (key === "Enter" || key === " ")) {
          assert.instanceOf(target, HTMLElement);
          target.click();
        }

        if (key === " ") document.activeElement?.dispatchEvent(new KeyboardEvent("keyup", init));
        yield* settle;
      });

    const focused = () => document.activeElement?.querySelector("span > span")?.textContent;
    const open = () => box().getAttribute("aria-expanded") === "true";
    const status = () => root.querySelector("output")?.textContent;

    box().focus();

    return { root, box, options, key, focused, open, status };
  });

describe("Select keys", () => {
  it.effect("focuses only the referenced trigger and restores it after Escape", () =>
    Effect.gen(function* () {
      const select = yield* mount("pair");
      const second = select.root.querySelectorAll("[role='combobox']")[1];
      const action = select.root.querySelector<HTMLButtonElement>("button:not([role])");

      assert.isDefined(second);
      assert.isNotNull(action);
      action.click();
      yield* settle;
      expect(document.activeElement).toBe(second);
      expect(select.options()).toHaveLength(0);
      yield* select.key("Enter");
      expect(select.focused()).toBe("Every week");
      yield* select.key("Escape");
      expect(document.activeElement).toBe(second);
      expect(select.status()).toBe("Chosen: weekly. Picks: 0");
    }),
  );

  for (const opener of ["Enter", " ", "ArrowDown", "ArrowUp"]) {
    it.effect(`opens on "${opener}" at the picked option`, () =>
      Effect.gen(function* () {
        const select = yield* mount("picked");

        yield* select.key(opener);
        expect(select.open()).toBe(true);
        expect(select.options()).toHaveLength(5);
        expect(select.focused()).toBe("Every week");
        expect(document.activeElement?.getAttribute("aria-selected")).toBe("true");
      }),
    );
  }

  it.effect("moves with arrows, Home and End and picks once", () =>
    Effect.gen(function* () {
      const select = yield* mount("picked");

      yield* select.key("Enter");
      yield* select.key("ArrowDown");
      expect(select.focused()).toBe("Every month");
      yield* select.key("ArrowUp");
      yield* select.key("ArrowUp");
      expect(select.focused()).toBe("Daily");
      yield* select.key("End");
      expect(select.focused()).toBe("Every year");
      yield* select.key("Home");
      expect(select.focused()).toBe("Does not repeat");
      expect(select.status()).toBe("Chosen: weekly. Picks: 0");
      yield* select.key("Enter");
      expect(select.open()).toBe(false);
      expect(select.status()).toBe("Chosen: once. Picks: 1");
      expect(document.activeElement).toBe(select.box());
    }),
  );

  it.effect("picks with Space", () =>
    Effect.gen(function* () {
      const select = yield* mount("picked");

      yield* select.key("Enter");
      yield* select.key("ArrowDown");
      yield* select.key(" ");
      expect(select.status()).toBe("Chosen: monthly. Picks: 1");
    }),
  );

  it.effect("jumps by typing, open or closed", () =>
    Effect.gen(function* () {
      const select = yield* mount("picked");

      yield* select.key("Enter");
      yield* select.key("d");
      yield* select.key("a");
      expect(select.focused()).toBe("Daily");
      yield* select.key("Escape");
      expect(select.status()).toBe("Chosen: weekly. Picks: 0");
    }),
  );

  it.effect("closes on Escape without picking and returns focus", () =>
    Effect.gen(function* () {
      const select = yield* mount("picked");

      yield* select.key("Enter");
      yield* select.key("ArrowDown");
      yield* select.key("Escape");
      expect(select.open()).toBe(false);
      expect(select.status()).toBe("Chosen: weekly. Picks: 0");
      expect(document.activeElement).toBe(select.box());
    }),
  );

  it.effect("sends nothing for the option already picked", () =>
    Effect.gen(function* () {
      const select = yield* mount("picked");

      yield* select.key("Enter");
      yield* select.key("Enter");
      expect(select.open()).toBe(false);
      expect(select.status()).toBe("Chosen: weekly. Picks: 0");
    }),
  );

  it.effect("highlights a disabled option without picking it", () =>
    Effect.gen(function* () {
      const select = yield* mount("oneDisabled");

      yield* select.key("Enter");
      yield* select.key("End");
      expect(select.focused()).toBe("Bake a cake");
      expect(document.activeElement?.getAttribute("aria-disabled")).toBe("true");
      expect(document.activeElement?.getAttribute("aria-describedby")).toBeTruthy();
      yield* select.key("Enter");
      expect(select.open()).toBe(true);
      expect(select.status()).toBe("Chosen: park. Picks: 0");
    }),
  );

  it.effect("treats an empty string as a choice like any other", () =>
    Effect.gen(function* () {
      const select = yield* mount("optional");

      expect(select.box().textContent).toBe("No owner");
      yield* select.key("Enter");
      expect(document.activeElement?.getAttribute("aria-selected")).toBe("true");
      yield* select.key("ArrowDown");
      yield* select.key("Enter");
      expect(select.status()).toBe("Chosen: kit. Picks: 1");
      yield* select.key("Enter");
      yield* select.key("Home");
      yield* select.key("Enter");
      expect(select.box().textContent).toBe("No owner");
      expect(select.status()).toContain("Picks: 2");
    }),
  );

  it.effect("stays usable when the picked option is removed while open", () =>
    Effect.gen(function* () {
      const select = yield* mount("picked");

      yield* select.key("Enter");
      select.root.firstElementChild?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "F2", bubbles: true }),
      );
      yield* settle;
      expect(select.open()).toBe(true);
      expect(select.options()).toHaveLength(4);
      expect(select.box().textContent).toBe("No longer available");
      yield* select.key("ArrowDown");
      expect(select.focused()).toBe("Does not repeat");
      yield* select.key("Escape");
      expect(document.activeElement).toBe(select.box());
    }),
  );
});
