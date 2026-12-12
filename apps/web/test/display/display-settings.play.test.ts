// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import { Effect, Scheduler } from "effect";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { DisplaySettings } from "../../src/display/display-settings.ts";
import { readWallIdleReturn, wallIdleStorageKey } from "../../src/display/wall-idle-preference.ts";

const settle = Effect.promise(() => setImmediate());

const mountSettings = Effect.fnUntraced(function* () {
  const container = document.createElement("div");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));

  yield* BrowserHost.mountEffect(DisplaySettings, {}, container, { head: false }).pipe(
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
  );

  yield* settle;

  const toggle = container.querySelector<HTMLButtonElement>('button[role="switch"]');
  assert.isNotNull(toggle);

  return { toggle, alert: () => container.querySelector('[role="alert"]')?.textContent };
});

it.effect("defaults to off and saves the setting for the next Settings visit", () =>
  Effect.gen(function* () {
    localStorage.removeItem(wallIdleStorageKey);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => localStorage.removeItem(wallIdleStorageKey)),
    );

    yield* Effect.scoped(
      Effect.gen(function* () {
        const { toggle } = yield* mountSettings();

        expect(toggle.getAttribute("aria-checked")).toBe("false");
        toggle.click();
        yield* settle;
        expect(toggle.getAttribute("aria-checked")).toBe("true");
        expect(readWallIdleReturn()).toBe(true);
      }),
    );

    const { toggle } = yield* mountSettings();

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    toggle.click();
    yield* settle;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(readWallIdleReturn()).toBe(false);
  }),
);

it.effect("keeps the switch off when the browser blocks storage access", () =>
  Effect.gen(function* () {
    const storage = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new DOMException("Blocked storage", "SecurityError");
    });

    yield* Effect.addFinalizer(() => Effect.sync(() => storage.mockRestore()));

    const { toggle, alert } = yield* mountSettings();

    expect(toggle.disabled).toBe(true);
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(alert()).toBe("Display preferences are unavailable in this browser.");
  }),
);

it.effect("preserves the previous value when storage rejects a write", () =>
  Effect.gen(function* () {
    localStorage.removeItem(wallIdleStorageKey);

    const storage = vi.spyOn(window, "localStorage", "get").mockReturnValue({
      length: 0,
      clear: () => undefined,
      getItem: () => null,
      key: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new DOMException("Full storage", "QuotaExceededError");
      },
    });

    yield* Effect.addFinalizer(() => Effect.sync(() => storage.mockRestore()));

    const { toggle, alert } = yield* mountSettings();

    toggle.click();
    yield* settle;
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    expect(alert()).toBe("This browser couldn’t save the display preference.");
  }),
);
