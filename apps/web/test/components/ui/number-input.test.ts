// @vitest-environment happy-dom
import { assert, describe, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { NumberInputExample } from "./number-input.cases.ts";

const settle = Effect.promise(async () => {
  for (let turn = 0; turn < 3; turn++) {
    await setImmediate();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  }
});

const mount = Effect.fnUntraced(function* (props: {
  readonly value?: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly disabled?: boolean;
}) {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  yield* BrowserHost.mountEffect(
    NumberInputExample,
    { label: "Minutes", form: true, ...props },
    container,
    { head: false },
  ).pipe(Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")));
  yield* settle;

  const input = container.querySelector<HTMLInputElement>("input[type='text']");
  assert.isNotNull(input);

  const button = (name: "Decrease" | "Increase") => {
    const found = container.querySelector<HTMLButtonElement>(
      `button[aria-label='${name} Minutes']`,
    );

    assert.isNotNull(found);

    return found;
  };

  const press = (name: "Decrease" | "Increase") =>
    Effect.gen(function* () {
      const element = button(name);
      const pointer = { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse" };

      element.dispatchEvent(new PointerEvent("pointerdown", pointer));
      element.dispatchEvent(new PointerEvent("pointerup", pointer));
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
      yield* settle;
    });

  const key = (key: string, modifiers: KeyboardEventInit = {}) =>
    Effect.gen(function* () {
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...modifiers }),
      );
      yield* settle;
    });

  const type = (text: string) =>
    Effect.gen(function* () {
      input.focus();
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      yield* settle;
    });

  const blur = Effect.gen(function* () {
    input.blur();
    yield* settle;
  });

  const submit = Effect.gen(function* () {
    container.querySelector("form")?.requestSubmit();
    yield* settle;
  });

  return {
    input,
    button,
    press,
    key,
    type,
    blur,
    submit,
    sent: () => container.querySelector("[role='log']")?.textContent,
    saved: () => container.querySelector("[role='status']")?.textContent,
  };
});

describe("NumberInput behavior", () => {
  it.live("shows the limit it sent when Enter follows a number past it, and keeps focus", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 300, min: 120 });

      yield* box.type("119");
      expect(box.input.value).toBe("119");
      yield* box.key("Enter", { isComposing: true });
      expect(box.input.value).toBe("119");
      yield* box.key("Enter");
      expect(box.input.value).toBe("120");
      expect(document.activeElement).toBe(box.input);
      yield* box.submit;
      expect(box.saved()).toBe("Saved 120");
    }),
  );

  it.live("sends each button press once", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25 });

      yield* box.press("Increase");
      yield* box.press("Decrease");
      expect(box.input.value).toBe("25");
      expect(box.sent()).toBe("[26,25]");
    }),
  );

  it.live("sends each arrow key once, and Home and End reach the limits", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25, min: 0, max: 1440 });

      for (const key of ["ArrowUp", "ArrowDown", "Home", "End"]) yield* box.key(key);

      expect(box.sent()).toBe("[26,25,0,1440]");
    }),
  );

  it.live("moves ten steps with Shift and one with Alt, and leaves Page Up alone", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25 });

      yield* box.key("ArrowUp", { shiftKey: true });
      yield* box.key("ArrowUp", { altKey: true });
      yield* box.key("PageUp");
      expect(box.sent()).toBe("[35,36]");
    }),
  );

  it.live("sends nothing past a limit, and says which button can do nothing", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 0, min: 0, max: 9 });

      expect(box.button("Decrease").getAttribute("aria-disabled")).toBe("true");
      expect(box.button("Increase").getAttribute("aria-disabled")).toBeNull();
      yield* box.press("Decrease");
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("lands on multiples of the step", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 7, min: 0, step: 5 });

      yield* box.press("Increase");
      yield* box.press("Increase");
      yield* box.press("Decrease");
      expect(box.sent()).toBe("[10,15,10]");
    }),
  );

  it.live("starts an empty box at the minimum", () =>
    Effect.gen(function* () {
      const box = yield* mount({ min: 1 });

      yield* box.press("Increase");
      expect(box.sent()).toBe("[1]");
    }),
  );

  it.live("sends typed numbers at once, limited, and null when cleared", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 0, min: 0, max: 59 });

      yield* box.type("7");
      yield* box.type("75");
      expect(box.sent()).toBe("[7,59]");
      expect(box.input.value).toBe("75");

      yield* box.blur;
      expect(box.input.value).toBe("59");

      yield* box.type("");
      expect(box.sent()).toMatch(/null\]$/);
    }),
  );

  it.live("rounds a fraction and drops what isn't a number", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25, min: 0 });

      yield* box.type("abc");
      yield* box.blur;
      expect(box.input.value).toBe("25");
      expect(box.sent()).toBe("[]");

      yield* box.type("2.6");
      yield* box.blur;
      expect(box.input.value).toBe("3");
    }),
  );

  it.live("loses nothing typed when the form is submitted at once", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25, min: 0 });

      yield* box.type("90");
      yield* box.submit;
      expect(box.saved()).toBe("Saved 90");
    }),
  );

  it.live("never changes with the wheel", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25 });

      box.input.focus();
      box.input.dispatchEvent(
        new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true }),
      );
      yield* settle;
      expect(box.sent()).toBe("[]");
    }),
  );

  it.live("sends nothing while disabled", () =>
    Effect.gen(function* () {
      const box = yield* mount({ value: 25, disabled: true });

      expect(box.input.disabled).toBe(true);
      yield* box.press("Increase");
      yield* box.key("ArrowUp");
      expect(box.sent()).toBe("[]");
    }),
  );
});
