import type { RewardBalance, RewardReceipt } from "@fridgedoor/domain/rewards";
import { Match, Result, type Effect } from "effect";
import type { Observation } from "everystate";
import { ada, requestId, rewardDraft, sam, type rewardsFixture } from "./rewards-fixture.ts";

type Snapshot = Effect.Success<Effect.Success<ReturnType<typeof rewardsFixture>>["snapshot"]>;

export interface RewardTraceEntry {
  readonly snapshot: Snapshot;
  readonly step?: Omit<Observation, "state">;
  readonly result?: Result.Result<RewardReceipt, { readonly _tag: string }>;
}

const index = (seen: string[], value: string) => {
  const previous = seen.indexOf(value);

  return previous < 0 ? seen.push(value) - 1 : previous;
};

/** Project observed rows and responses. Partial records omit the model's private review bookkeeping. */
export function rewardsTrace(
  entries: readonly RewardTraceEntry[],
  memberCount: number,
  slotCount: number,
): Observation[] {
  const members = [ada.id, sam.id].slice(0, memberCount);
  const tasks = Array.from({ length: slotCount }, (_, i) => `plants-${i + 1}`);

  const versions = members.map(
    () => ({ incarnation: [], balance: [], goal: [] }) satisfies Record<string, string[]>,
  );

  const catalogVersions: string[] = [];

  const balance = (value: RewardBalance, history: string[]) => ({
    ...value,
    version: index(history, value.version),
  });

  const receipt = (value: RewardReceipt) => {
    const member = members.indexOf(value.memberId);
    const history = versions[member];

    if (history === undefined) throw new Error(`Unexpected receipt member ${value.memberId}`);

    return {
      member: member + 1,
      incarnation: index(history.incarnation, value.memberIncarnation) + 1,
      memberName: value.memberName === "Ada renamed" ? 2 : 1,
      rewardName: value.rewardName === rewardDraft.name ? 1 : 2,
      cost: value.starCost,
      balance: balance(value.balance, history.balance),
      "...": 0,
    };
  };

  return entries.map(({ step, snapshot, result }) => {
    const [reward] = snapshot.catalog;

    if (reward === undefined) throw new Error("Expected the observed reward");

    const observedMembers = members.map((id, i) => {
      const account = snapshot.accounts.find((entry) => entry.memberId === id);
      const history = versions[i];

      if (history === undefined) throw new Error(`Missing version history for ${id}`);

      if (account === undefined) return { live: false, "...": 0 };

      return {
        live: true,
        incarnation: index(history.incarnation, account.memberIncarnation) + 1,
        name: account.memberName === "Ada renamed" ? 2 : 1,
        goal: account.goal !== null,
        goalVersion: index(history.goal, account.goalVersion),
        balance: balance(account.balance, history.balance),
        "...": 0,
      };
    });

    const slots = members.map((memberId) =>
      tasks.map((taskId) => {
        const completion = snapshot.completions.find(
          ({ task_id, slot }) => task_id === taskId && slot === memberId,
        );

        const credit = snapshot.recognition.find(
          (entry) => entry.taskId === taskId && entry.memberId === memberId,
        );

        if (completion?.status === "done") {
          if (credit === undefined) return "pending";

          return credit.starredAt === null ? "done" : "starred";
        }

        return completion?.status ?? "pending";
      }),
    );

    const saved = snapshot.history.find((entry) => entry.requestId === requestId(1));

    const state = {
      ledger: {
        members: observedMembers,
        slots,
        tasks: tasks.map((id) => snapshot.tasks.some((task) => task.id === id)),
        receipts: [saved === undefined ? { member: 0, "...": 0 } : receipt(saved)],
        reward: {
          status: reward.archived ? "archived" : "active",
          name: reward.name === rewardDraft.name ? 1 : 2,
          cost: reward.starCost,
          version: index(catalogVersions, reward.version),
        },
      },
      changes: snapshot.changes,
    };

    if (result === undefined) return { ...step, state };

    const response = Result.match(result, {
      onSuccess: (value) => ({ outcome: "receipt", returned: receipt(value) }),
      onFailure: ({ _tag }) => ({
        outcome: Match.value(_tag).pipe(
          Match.when("RewardReviewChanged", () => "changed"),
          Match.when("InsufficientRewardStars", () => "insufficient"),
          Match.when("Conflict", () => "conflict"),
          Match.orElse(() => {
            throw new Error(`Unexpected reward failure ${_tag}`);
          }),
        ),
        returned: { member: 0, "...": 0 },
      }),
    });

    return { ...step, state: { ...state, ...response } };
  });
}
