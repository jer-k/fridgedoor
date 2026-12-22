import { assert, describe, layer } from "@effect/vitest";
import type { ReminderAction } from "@fridgedoor/domain/reminders";
import { Conflict } from "@fridgedoor/domain/shared";
import { Effect, Result } from "effect";
import type { Observation } from "everystate";
import {
  databases,
  display,
  fixture,
  initialTime,
  options,
  uuid,
  write,
} from "./reminders-fixture.ts";
import { checkTrace } from "./reminders-spec.ts";

interface ActionObservation {
  revision: number;
  option: number;
  publications: number;
  latest?: number;
  returned?: { version: number; action: string; deadline: number };
}

describe.each(databases)("Reminder conformance on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "matches a late snooze receipt after another action, changed settings and expiry",
      () =>
        Effect.gen(function* () {
          const f = yield* fixture();
          yield* Effect.gen(function* () {
            const trace: Observation[] = [];
            const operations = [uuid(1), uuid(2), uuid(3)];

            const version = (id: string | null) =>
              id === null ? 0 : operations.indexOf(id) < 0 ? -1 : operations.indexOf(id) + 1;

            const observe = Effect.fnUntraced(function* (
              step?: Omit<Observation, "state">,
              result?: Result.Result<
                typeof ReminderAction.Type,
                Conflict | { readonly _tag: "DatabaseUnavailable" }
              >,
            ) {
              const settings = yield* f.store.getSettings(display);
              const items = yield* f.list();

              const state: ActionObservation = {
                revision: settings.version,
                option: !settings.enabled ? 0 : settings.quietHours === null ? 1 : 2,
                publications: yield* f.changes,
              };

              if (items[0] !== undefined) state["latest"] = version(items[0].version);

              if (result !== undefined) {
                if (Result.isFailure(result)) {
                  assert.instanceOf(result.failure, Conflict);
                  state["returned"] = { version: -1, action: "", deadline: -1 };
                } else {
                  const receipt = result.success;
                  state["returned"] = {
                    version: version(receipt.version),
                    action: receipt.action,
                    deadline:
                      receipt.snoozedUntil === null
                        ? -1
                        : (Date.parse(receipt.snoozedUntil) - Date.parse(initialTime)) / 300_000,
                  };
                }
              }

              trace.push({ ...step, state: { ...state } });
            });

            yield* f.seedEvent("2026-06-01T09:20:00Z");
            yield* observe();
            yield* f.store.updateSettings(display, {
              ...options,
              version: 0,
              eventLeadMinutes: 20,
            });
            yield* observe({ action: "Save", params: [0, 1] });
            const item = yield* f.item();
            const first = write(1, item, "snooze");

            const send = (payload: typeof first) =>
              f.service.act(display, item.reminderId, "UTC", payload).pipe(Effect.result);

            yield* observe({ action: "Capture", params: [1] });
            yield* f.beforeWrite(observe({ action: "Check", params: [1] }).pipe(Effect.orDie));
            yield* observe({ action: "Deliver", params: [1, false] }, yield* send(first));
            yield* f.at("2026-06-01T09:05:00.127Z");
            yield* observe({ action: "Tick" });
            yield* f.at("2026-06-01T09:10:00.127Z");
            yield* observe({ action: "Tick" });
            const current = yield* f.item();
            yield* observe({ action: "Capture", params: [3] });
            yield* f.beforeWrite(observe({ action: "Check", params: [3] }).pipe(Effect.orDie));
            yield* observe(
              { action: "Deliver", params: [3, false] },
              yield* send(write(3, current)),
            );
            yield* f.beforeWrite(Effect.void);
            yield* f.store.updateSettings(display, { ...options, version: 1, enabled: false });
            yield* observe({ action: "Save", params: [1, 0] });
            yield* f.at("2026-06-01T09:15:00.127Z");
            yield* observe({ action: "Tick" });
            yield* f.at("2026-06-01T09:20:00.127Z");
            yield* observe({ action: "Tick" });
            const retryLine = trace.length + 1;
            yield* observe({ action: "Deliver", params: [1, false] }, yield* send(first));
            yield* observe(
              { action: "Deliver", params: [1, true] },
              yield* send({ ...first, action: "dismiss" }),
            );

            yield* Effect.promise(() =>
              checkTrace("Receipts", trace, retryLine, {
                returned: { version: 1, action: "snooze", deadline: 99 },
              }),
            );
          }).pipe(f.withClock);
        }),
    );
  });
});
