// @vitest-environment happy-dom
import { assert, expect, it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect, Exit, Predicate, Scheduler, Scope } from "effect";
import { TestClock } from "effect/testing";
import { MessageLog } from "effect/ui";
import { BrowserHost } from "effect/ui/html";
import { setImmediate } from "node:timers/promises";
import { vi } from "vitest";
import { IdleDetectorCases } from "./idle-detector.cases.ts";

const settle = Effect.promise(() => setImmediate());

const advance = (millis: number) => TestClock.adjust(millis).pipe(Effect.andThen(settle));

const pendingTimers = TestClock.testClockWith((clock) =>
  Effect.sync(() => clock.stateUnsafe().sleeps.length),
);

const mountDetector = Effect.fnUntraced(function* () {
  const zones = fromCase(IdleDetectorCases.zones);
  const container = document.createElement("main");
  document.body.append(container);
  yield* Effect.addFinalizer(() => Effect.sync(() => container.remove()));
  const scope = yield* Scope.fork(yield* Effect.scope);
  const frames: MessageLog.WireEntry[] = [];

  const log = yield* MessageLog.makeEncoded((batch) =>
    Effect.sync(() => {
      frames.push(...batch);
    }),
  );

  let props = zones.args;

  const root = yield* BrowserHost.mountEffect(zones.component, props, container, {
    head: false,
  }).pipe(
    Effect.provideService(Scope.Scope, scope),
    Effect.provideService(Scheduler.Scheduler, new Scheduler.MixedScheduler("sync")),
    Effect.provideService(MessageLog.MessageLog, log),
  );

  yield* settle;

  const find = (selector: string) => {
    const element = container.querySelector<HTMLElement>(selector);
    assert.isNotNull(element);

    return element;
  };

  return {
    find,
    status: () => find('[role="status"]').textContent,
    model: root.model,
    updates: () =>
      frames.flatMap((frame) =>
        Predicate.isTagged(frame, "Update") && frame.component === "IdleDetector"
          ? [frame.message]
          : [],
      ),
    setProps: (changes: Partial<typeof props>) =>
      Effect.sync(() => {
        props = { ...props, ...changes };
        root.setProps(props);
      }).pipe(Effect.andThen(settle)),
    close: Scope.close(scope, Exit.void).pipe(Effect.andThen(settle)),
  };
});

const dispatch = (element: HTMLElement, event: Event) =>
  Effect.sync(() => element.dispatchEvent(event)).pipe(Effect.tap(() => settle));

it.effect("counts only zone activity and emits one event for each idle and wake transition", () =>
  Effect.gen(function* () {
    const detector = yield* mountDetector();
    const schedule = detector.find('[name="schedule-note"]');
    const outside = detector.find('[name="outside-note"]');

    expect(detector.status()).toBe("Active");
    expect(yield* pendingTimers).toBe(1);
    yield* advance(700);
    expect(
      yield* dispatch(
        schedule,
        new PointerEvent("pointermove", { bubbles: true, cancelable: true }),
      ),
    ).toBe(true);
    yield* advance(700);
    yield* dispatch(outside, new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    yield* advance(799);
    expect(detector.status()).toBe("Active");
    expect(yield* pendingTimers).toBe(1);

    yield* advance(1);
    expect(detector.status()).toBe("Idle");
    expect(schedule.closest("[data-idle-zone]")?.hasAttribute("data-idle")).toBe(true);
    expect(detector.model()?.idleEvents).toBe(1);
    expect(yield* pendingTimers).toBe(0);
    yield* advance(3000);
    expect(detector.model()?.idleEvents).toBe(1);

    schedule.focus();
    yield* settle;
    expect(detector.status()).toBe("Active");
    expect(detector.model()).toMatchObject({ wakeEvents: 1, lastWakeReason: "activity" });

    const key = new KeyboardEvent("keydown", { key: "b", bubbles: true, cancelable: true });
    expect(yield* dispatch(schedule, key)).toBe(true);
    expect(document.activeElement).toBe(schedule);
    yield* advance(1500);

    const chore = detector.find('[aria-label="Chore notes"] button');
    yield* dispatch(chore, new Event("scroll"));
    expect(detector.status()).toBe("Active");
    expect(detector.model()).toMatchObject({
      idleEvents: 2,
      wakeEvents: 2,
      lastWakeReason: "activity",
    });
    yield* advance(1500);

    expect(
      yield* dispatch(chore, new Event("touchstart", { bubbles: true, cancelable: true })),
    ).toBe(true);
    chore.click();
    yield* settle;
    expect(detector.status()).toBe("Active");
    expect(detector.model()).toMatchObject({ idleEvents: 3, wakeEvents: 3, noteClicks: 1 });
  }),
);

it.effect("wakes on the first event and uses the exact trailing timestamp of a burst", () =>
  Effect.gen(function* () {
    const detector = yield* mountDetector();
    const schedule = detector.find('[name="schedule-note"]');
    const chore = detector.find('[aria-label="Chore notes"] button');
    yield* advance(1500);
    const updatesBeforeBurst = detector.updates().length;

    yield* dispatch(schedule, new PointerEvent("pointermove", { bubbles: true }));
    expect(detector.status()).toBe("Active");
    expect(detector.model()?.wakeEvents).toBe(1);

    for (let event = 0; event < 60; event++) {
      yield* advance(20);
      yield* dispatch(schedule, new PointerEvent("pointermove", { bubbles: true }));
    }

    yield* advance(299.5);
    yield* dispatch(chore, new Event("scroll"));
    const leadingReport = detector.updates().slice(updatesBeforeBurst);
    expect(leadingReport).toMatchObject([{ now: 1500 }]);
    expect(leadingReport).toHaveProperty("0._tag", "ObservedActivity");
    expect(yield* pendingTimers).toBe(1);

    yield* advance(1499.5);
    expect(detector.status()).toBe("Active");
    yield* advance(0.5);
    expect(detector.status()).toBe("Idle");
    const reports = detector.updates().slice(updatesBeforeBurst);
    expect(reports).toMatchObject([{ now: 1500 }, { lastActivityAt: 2999.5 }]);
    expect(reports).toHaveProperty("1._tag", "CheckedDeadline");
    expect(yield* pendingTimers).toBe(0);
    yield* advance(3000);
    expect(detector.model()).toMatchObject({ idleEvents: 2, wakeEvents: 1 });
  }),
);

it.effect("resets the interval on demand and uses live thresholds while active", () =>
  Effect.gen(function* () {
    const detector = yield* mountDetector();
    const reset = detector.find('[name="reset-idle"]');
    yield* advance(1000);
    reset.click();
    yield* settle;
    yield* advance(700);
    yield* dispatch(detector.find('[name="schedule-note"]'), new Event("scroll"));
    yield* advance(300);
    expect(detector.status()).toBe("Active");

    yield* detector.setProps({ idleAfterMs: 1000 });
    yield* advance(699);
    expect(detector.status()).toBe("Active");
    yield* advance(1);
    expect(detector.status()).toBe("Idle");
    expect(detector.model()).toMatchObject({ idleEvents: 1, wakeEvents: 0 });
    yield* detector.setProps({ idleAfterMs: 3000 });
    expect(detector.status()).toBe("Idle");
    expect(yield* pendingTimers).toBe(0);

    reset.click();
    yield* settle;
    expect(detector.status()).toBe("Active");
    expect(detector.model()).toMatchObject({ wakeEvents: 1, lastWakeReason: "reset" });
    yield* advance(2999);
    expect(detector.status()).toBe("Active");
    yield* advance(1);
    expect(detector.status()).toBe("Idle");
    expect(detector.model()).toMatchObject({ idleEvents: 2, wakeEvents: 1 });
  }),
);

it.effect(
  "releases its listeners and deadline when zones disappear, detection pauses, and on unmount",
  () =>
    Effect.gen(function* () {
      const detector = yield* mountDetector();
      const scheduleZone = detector.find('[aria-label="Schedule notes"]');
      const choreZone = detector.find('[aria-label="Chore notes"]');
      const removeScheduleListener = vi.spyOn(scheduleZone, "removeEventListener");
      const removeChoreListener = vi.spyOn(choreZone, "removeEventListener");

      yield* detector.setProps({ secondZone: false });
      expect(removeChoreListener).toHaveBeenCalledWith("touchstart", expect.any(Function), {
        capture: true,
        passive: true,
      });
      expect(removeScheduleListener).not.toHaveBeenCalled();
      expect(yield* pendingTimers).toBe(1);

      yield* advance(1000);
      yield* detector.setProps({ enabled: false });
      expect(removeScheduleListener).toHaveBeenCalledWith("keydown", expect.any(Function), {
        capture: true,
        passive: true,
      });
      expect(yield* pendingTimers).toBe(0);
      yield* dispatch(scheduleZone, new PointerEvent("pointermove"));
      yield* advance(3000);
      expect(detector.status()).toBe("Disabled");
      expect(detector.model()).toMatchObject({ idleEvents: 0, wakeEvents: 0 });

      yield* detector.setProps({ enabled: true });
      expect(yield* pendingTimers).toBe(1);
      yield* advance(1499);
      expect(detector.status()).toBe("Active");
      expect(detector.model()).toMatchObject({ idleEvents: 0, wakeEvents: 0 });
      yield* advance(1);
      expect(detector.status()).toBe("Idle");

      yield* detector.setProps({ enabled: false });
      expect(detector.status()).toBe("Disabled");
      expect(scheduleZone.hasAttribute("data-idle")).toBe(false);
      yield* dispatch(scheduleZone, new Event("scroll"));
      yield* detector.setProps({ enabled: true });
      expect(detector.status()).toBe("Active");
      expect(detector.model()).toMatchObject({ idleEvents: 1, wakeEvents: 0 });
      expect(yield* pendingTimers).toBe(1);
      removeScheduleListener.mockClear();

      yield* detector.close;
      expect(removeScheduleListener).toHaveBeenCalledWith("pointermove", expect.any(Function), {
        capture: true,
        passive: true,
      });
      expect(yield* pendingTimers).toBe(0);
    }),
);
