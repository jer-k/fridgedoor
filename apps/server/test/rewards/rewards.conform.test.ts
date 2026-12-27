import { assert, describe, expect, layer } from "@effect/vitest";
import { Effect } from "effect";
import { conform, init, type Observation } from "everystate";
import { MemberStore } from "../../src/members/store.ts";
import { TaskStore } from "../../src/tasks/store.ts";
import { ada, redemption, rewardsDatabases, rewardsFixture, timeZone } from "./rewards-fixture.ts";
import { rewardsSpec } from "./rewards-spec.ts";
import { rewardsTrace, type RewardTraceEntry } from "./rewards-trace.ts";

const checkTrace = (config: "Revision" | "Account", trace: Observation[]) =>
  Effect.gen(function* () {
    expect(trace.flatMap(({ state }) => state?.["outcome"] ?? [])).toEqual([
      "receipt",
      "conflict",
      "receipt",
    ]);

    if (!process.env.FRIDGEDOOR_VERIFY_MODEL) return;
    yield* Effect.promise(() => init());
    const spec = rewardsSpec(config);
    const result = conform({ ...spec, trace });
    expect(result.status, JSON.stringify({ result, trace }, null, 2)).toBe("conforms");
    expect(result.matched).toBe(trace.length);

    const firstDelivery = trace.findIndex((entry) => entry.action === "Deliver");
    const lastDelivery = trace.findLastIndex((entry) => entry.action === "Deliver");
    assert.isAtLeast(firstDelivery, 0);
    assert.isAbove(lastDelivery, firstDelivery);

    for (const [step, wrong] of [
      [firstDelivery, { changes: trace[firstDelivery - 1]?.state?.["changes"] }],
      [lastDelivery, { returned: { cost: 2, "...": 0 } }],
    ] as const) {
      const corrupted = trace.map((entry, i) =>
        i === step ? { ...entry, state: { ...entry.state, ...wrong } } : entry,
      );

      const mismatch = conform({ ...spec, trace: corrupted });
      expect(mismatch.status).toBe("mismatch");
      expect(mismatch.line).toBe(step + 1);
    }
  });

describe.each(rewardsDatabases)("Reward ledger traces on $dialect", ({ fixtureLayer }) => {
  layer(fixtureLayer, { buildPerTest: true, excludeTestServices: true })((it) => {
    it.effect.each(["Revision", "Account"] as const)("conforms through %s", (config) =>
      Effect.gen(function* () {
        const slotCount = config === "Revision" ? 2 : 1;
        const f = yield* rewardsFixture(slotCount);
        const tasks = yield* TaskStore;
        const members = yield* MemberStore;
        const entries: RewardTraceEntry[] = [{ snapshot: yield* f.snapshot }];

        const record = Effect.fnUntraced(function* (action: string, ...params: unknown[]) {
          const step = params.length > 0 ? { action, params } : { action };
          entries.push({ step, snapshot: yield* f.snapshot });
        });

        const reward = f.initialReward;
        yield* tasks.complete({ ...f.target(), status: "done" }, timeZone);
        yield* record("Credit", 1, 1, "done");

        const star = yield* tasks.setRecognition({
          ...(yield* f.recognition(ada.id, "plants-1")),
          starred: true,
        });

        yield* record("Credit", 1, 1, "starred");

        const account = yield* f.rewards.getMember(ada.id);

        if (config === "Account") {
          yield* record("ObserveGoal", 1, true);
          yield* f.rewards.setGoal(ada.id, {
            goalVersion: account.goalVersion,
            reward: { id: reward.id, version: reward.version },
          });
          yield* record("DeliverGoal");
        }

        const request = redemption(yield* f.rewards.getMember(ada.id), reward, 1);
        yield* record("Observe", 1, 1);

        const deliver = Effect.fnUntraced(function* (amended: boolean) {
          const result = yield* f.rewards
            .redeem(amended ? { ...request, rewardVersion: "amended" } : request)
            .pipe(Effect.result);

          entries.push({
            step: { action: "Deliver", params: [1, amended] },
            snapshot: yield* f.snapshot,
            result,
          });
        });

        yield* deliver(false);
        yield* deliver(true);

        if (config === "Account") {
          yield* members.remove(ada.id, f.memberVersion);
          yield* record("DeleteMember", 1);
          yield* members.create(ada.id, ada);
          yield* record("Recreate", 1);
        } else {
          yield* tasks.setRecognition({ ...star, starred: false });
          yield* record("Unstar", 1, 1);
          yield* f.rewards.archive(reward.id, reward.version);
          yield* record("CatalogWrite", "archived");
        }

        yield* deliver(false);

        yield* checkTrace(config, rewardsTrace(entries, config === "Account" ? 2 : 1, slotCount));
      }),
    );
  });
});
