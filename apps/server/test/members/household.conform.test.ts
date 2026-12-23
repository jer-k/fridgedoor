import { assert, describe, layer } from "@effect/vitest";
import type { HouseholdTimeZone } from "@fridgedoor/domain/household-time-zone";
import { Effect, Ref, Result } from "effect";
import type { Observation } from "everystate";
import { client, databases, member, params, Publications, snapshot } from "./household-fixture.ts";
import { checkTrace } from "./household-spec.ts";

describe.each(databases)("Household HTTP conformance on $dialect", ({ server }) => {
  layer(server, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect(
      "observes member and account identities across duplicate create, delete and reuse",
      () =>
        Effect.gen(function* () {
          const { members } = yield* client;
          const events = yield* Publications;
          const trace: Observation[] = [];
          const versions = new Map<string, number>();
          const rewardIds = new Map<string, number>();
          const allowanceIds = new Map<string, number>();

          function identity(ids: Map<string, number>, id: string | undefined, notices: number) {
            if (id === undefined) return 0;

            if (!ids.has(id)) ids.set(id, notices);

            return ids.get(id);
          }

          const observe = Effect.fnUntraced(function* (
            action?: string,
            params?: Observation["params"],
            outcome?: string,
          ) {
            const [person] = yield* members.list();

            const {
              rewards: [reward],
              allowances: [allowance],
            } = yield* snapshot;

            const notices = (yield* Ref.get(events)).length;
            trace.push({
              ...(action !== undefined && { action }),
              ...(params !== undefined && { params }),
              state: {
                version: identity(versions, person?.version, notices),
                reward: identity(rewardIds, reward?.incarnation, notices),
                allowance: identity(allowanceIds, allowance?.incarnation, notices),
                notices,
                ...(outcome !== undefined && { outcome }),
              },
            });
          });

          yield* observe();
          const first = yield* members.create({ payload: member });
          yield* observe("Create", [false], "ok");

          const before = yield* snapshot;

          const duplicate = yield* members
            .create({ payload: { ...member, name: "Other" } })
            .pipe(Effect.flip);

          assert.deepEqual(yield* snapshot, before);
          yield* observe("Create", [false], duplicate._tag);

          yield* members.remove({ params, query: { version: first.version } });
          yield* observe("Remove", [1], "ok");

          const second = yield* members.create({ payload: member });
          assert.notEqual(second.version, first.version);
          yield* observe("Create", [false], "ok");
          const stale = yield* members.update({ params, payload: first }).pipe(Effect.flip);
          yield* observe("Edit", [1], stale._tag);

          yield* Effect.promise(() => checkTrace("Members", trace, 4, { allowance: 1 }));
        }),
    );

    it.effect("replays the last exact time zone save and rejects older saves after A, B, A", () =>
      Effect.gen(function* () {
        const { householdTimeZone } = yield* client;
        const events = yield* Publications;
        const trace: Observation[] = [];

        function zone(timeZone: string | null) {
          if (timeZone === null) return "unset";

          return timeZone === "UTC" ? "A" : "B";
        }

        const observe = Effect.fnUntraced(function* (
          request?: HouseholdTimeZone,
          outcome?: string,
        ) {
          const current = yield* householdTimeZone.get();
          trace.push({
            ...(request !== undefined && {
              action: "Save",
              params: [zone(request.timeZone), request.version],
            }),
            state: {
              zone: zone(current.timeZone),
              version: current.version,
              notices: (yield* Ref.get(events)).length,
              ...(outcome !== undefined && { outcome }),
            },
          });
        });

        const save = Effect.fnUntraced(function* (request: HouseholdTimeZone) {
          const result = yield* householdTimeZone.update({ payload: request }).pipe(Effect.result);

          if (Result.isSuccess(result))
            assert.deepEqual(result.success, yield* householdTimeZone.get());
          yield* observe(request, Result.isSuccess(result) ? "ok" : result.failure._tag);
        });

        yield* observe();
        const first = { timeZone: "UTC", version: 0 };
        yield* save(first);
        yield* save(first);
        yield* save({ timeZone: "Asia/Tokyo", version: 1 });
        yield* save({ timeZone: "UTC", version: 2 });
        yield* save(first);
        yield* save({ timeZone: "UTC", version: 2 });
        yield* save({ timeZone: "UTC", version: 3 });
        yield* Effect.promise(() => checkTrace("TimeZone", trace, 6, { outcome: "ok" }));
      }),
    );
  });
});
