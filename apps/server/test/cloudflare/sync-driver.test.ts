import { assert, it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { alarmDriver, runAlarm } from "../../src/cloudflare/sync-driver.ts";

const alarmStorage = () => {
  const alarms: number[] = [];

  const driver = alarmDriver({
    deleteAlarm: () => Promise.reject(new Error("Expected the alarm to be re-armed")),
    setAlarm: (time) => {
      alarms.push(Number(time));

      return Promise.resolve();
    },
  });

  return { alarms, driver };
};

it.effect("re-arms the alarm at the next due time when the poll step rejects", () =>
  Effect.gen(function* () {
    const { alarms, driver } = alarmStorage();

    yield* runAlarm({
      runStep: Effect.promise(() => Promise.reject(new Error("Poll step failed"))),
      reschedule: driver.reschedule(Effect.succeed(30_000)),
    });

    assert.deepStrictEqual(alarms, [30_000]);
  }),
);

it.effect("re-arms the alarm in one minute when calculating the next due time defects", () =>
  Effect.gen(function* () {
    const { alarms, driver } = alarmStorage();
    yield* TestClock.setTime(120_000);

    yield* driver.reschedule(Effect.die("Next due query defect"));

    assert.deepStrictEqual(alarms, [180_000]);
  }),
);
