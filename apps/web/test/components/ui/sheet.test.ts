// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { LibrarySheetExample, sheetExamples } from "./sheet.cases.ts";

const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 4; turn++) {
    await setImmediate();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
});

const mount = Effect.fnUntraced(function* (kind: keyof typeof sheetExamples) {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  yield* BrowserHost.mountEffect(LibrarySheetExample, sheetExamples[kind].props, container, {
    head: false,
  }).pipe(Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")));
  yield* settle;

  const button = (name: string) => {
    const found = [...container.querySelectorAll("button")].find(
      (element) => (element.getAttribute("aria-label") ?? element.textContent) === name,
    );

    assert.isDefined(found, name);

    return found;
  };

  const press = (element: HTMLElement) =>
    Effect.gen(function* () {
      element.focus();

      for (const type of ["pointerdown", "pointerup"]) {
        element.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "mouse" }),
        );
      }

      element.click();
      yield* settle;
    });

  const escape = Effect.gen(function* () {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
    yield* settle;
  });

  const outside = Effect.gen(function* () {
    const backdrop = container.querySelector<HTMLElement>(".fd-sheet-viewport");
    assert.isNotNull(backdrop);

    for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) {
      backdrop.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, pointerType: "mouse" }),
      );
    }

    yield* settle;
  });

  return {
    button,
    press,
    escape,
    outside,
    sheets: () => container.querySelectorAll('[role="dialog"]:not([inert] *)').length,
    named: (element: Element | null) =>
      element === null
        ? null
        : element
            .getAttribute("aria-labelledby")
            ?.split(" ")
            .map((id) => document.getElementById(id)?.textContent)
            .join(" "),
    dialog: () => container.querySelector<HTMLElement>('[role="dialog"]'),
    output: () => container.querySelector("output")?.textContent,
    status: () => container.querySelector('[role="status"]')?.textContent,
  };
});

describe("Sheet in a document", () => {
  it.effect("names and describes itself, takes focus and gives it back", () =>
    Effect.gen(function* () {
      const page = yield* mount("details");
      const trigger = page.button("See piano lesson");

      yield* page.press(trigger);

      const dialog = page.dialog();
      assert.isNotNull(dialog);
      expect(page.named(dialog)).toBe("Piano lesson");
      expect(
        document.getElementById(dialog.getAttribute("aria-describedby") ?? "")?.textContent,
      ).toBe("Thursday, 4:30 – 5:15 PM");
      expect(document.activeElement?.textContent).toBe("Piano lesson");
      expect(trigger.getAttribute("aria-expanded")).toBe("true");

      yield* page.press(page.button("Close"));
      expect(page.output()).toBe("Closed: 1, refused: 0");
      expect(document.activeElement).toBe(trigger);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
    }),
  );

  it.effect.each(["Escape", "an outside press", "an action"])("sends one close for %s", (way) =>
    Effect.gen(function* () {
      const page = yield* mount("details");

      yield* page.press(page.button("See piano lesson"));

      if (way === "Escape") yield* page.escape;
      else if (way === "an outside press") yield* page.outside;
      else yield* page.press(page.button("Not now"));

      expect(page.output()).toBe("Closed: 1, refused: 0");
    }),
  );

  it.effect("keeps focus on Close without sending a request during a save", () =>
    Effect.gen(function* () {
      const page = yield* mount("saving");
      yield* page.press(page.button("Try saving"));
      const close = page.button("Close");
      close.focus();
      page.button("Start saving").click();
      yield* settle;

      expect(document.activeElement).toBe(close);
      expect(close.disabled).toBe(false);
      expect(close.getAttribute("aria-disabled")).toBe("true");
      yield* page.press(close);
      expect(page.output()).toBe("Closed: 0, refused: 0");

      page.button("Finish saving").click();
      yield* settle;
      expect(document.activeElement).toBe(close);
      expect(close.hasAttribute("aria-disabled")).toBe(false);
      yield* page.press(close);
      expect(page.output()).toBe("Closed: 1, refused: 0");
    }),
  );

  it.effect("stays open when the caller refuses to close", () =>
    Effect.gen(function* () {
      const page = yield* mount("refuses");

      yield* page.press(page.button("See running timers"));
      yield* page.press(page.button("Close"));
      yield* page.escape;
      expect(page.status()).toBe("Still running. Close requests: 2");
      expect(page.button("See running timers").getAttribute("aria-expanded")).toBe("true");
      yield* page.press(page.button("Stop timers"));
      expect(page.button("See running timers").getAttribute("aria-expanded")).toBe("false");
    }),
  );

  it.effect("lets Escape close only the dialog on top", () =>
    Effect.gen(function* () {
      const page = yield* mount("nested");

      yield* page.press(page.button("See dinner plan"));
      yield* page.press(page.button("Remove dinner"));
      expect(page.sheets()).toBe(2);
      yield* page.escape;
      expect(page.output()).toBe("Closed: 0, refused: 0");
      expect(document.activeElement).toBe(page.button("Remove dinner"));
      yield* page.escape;
      expect(page.output()).toBe("Closed: 1, refused: 0");
    }),
  );

  it.effect("keeps an editor open on an outside press, not on Escape", () =>
    Effect.gen(function* () {
      const page = yield* mount("rename");

      yield* page.press(page.button("Rename list"));
      yield* page.outside;
      expect(page.output()).toBe("Closed: 0, refused: 0");
      yield* page.escape;
      expect(page.output()).toBe("Closed: 1, refused: 0");
    }),
  );

  it.effect("is a form only with onSubmit, which its submit button sends", () =>
    Effect.gen(function* () {
      const page = yield* mount("rename");

      yield* page.press(page.button("Rename list"));
      expect(page.dialog()?.querySelectorAll("form")).toHaveLength(1);
      yield* page.press(page.button("Save"));
      expect(page.output()).toBe("Closed: 0, refused: 0, saved: 1");

      const reading = yield* mount("details");

      yield* reading.press(reading.button("See piano lesson"));
      expect(reading.dialog()?.querySelector("form")).toBeNull();
    }),
  );

  it.effect("keeps a touch on a field or slider from swiping, only while it lasts", () =>
    Effect.gen(function* () {
      const page = yield* mount("form");

      yield* page.press(page.button("Filter chores"));

      const dialog = page.dialog();
      assert.isNotNull(dialog);
      dialog.querySelector("input")?.parentElement?.append(document.createElement("select"));
      expect(dialog.querySelector("select")).not.toBeNull();

      for (const control of dialog.querySelectorAll<HTMLElement>("input, select, textarea")) {
        const touch = (type: string, touches: ReadonlyArray<object>) =>
          control.dispatchEvent(
            Object.assign(new Event(type, { bubbles: true }), { touches: [...touches] }),
          );

        touch("touchstart", [{ clientX: 0, clientY: 0 }]);
        expect(control.getAttribute("data-swipe-ignore")).toBe("");
        touch("touchend", []);
        yield* settle;
        expect(control.getAttribute("data-swipe-ignore")).toBeNull();
      }
    }),
  );
});
