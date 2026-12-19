import {
  InsufficientRewardStars,
  RewardReceipt,
  RewardReviewChanged,
  type MemberRewards,
  type Reward,
  type RewardBalance,
  type RewardCreate,
  type RewardGoalWrite,
  type RewardRedemption,
  type RewardUpdate,
} from "@fridgedoor/domain/rewards";
import { Conflict, DatabaseUnavailable, NotFound } from "@fridgedoor/domain/shared";
import { Clock, Context, Effect, Layer, Schema } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { membersTable } from "../migrations/index.ts";
import { liveRecognition } from "../tasks/recognition.ts";
import { rewardAccountsTable, rewardReceiptsTable, rewardsTable } from "./migration.ts";
import { rewardTransaction } from "./write.ts";

interface RewardRow {
  readonly id: string;
  readonly name: string;
  readonly star_cost: number;
  readonly archived: number;
  readonly version: string;
}

interface AccountRow {
  readonly member_id: string;
  readonly member_name: string;
  readonly incarnation: string;
  readonly earned: string;
  readonly spent: string;
  readonly balance_version: string;
  readonly goal_version: string;
  readonly reward_id: string | null;
  readonly reward_name: string;
  readonly reward_cost: number;
  readonly reward_archived: number;
  readonly reward_version: string;
}

const readReward = (row: RewardRow): Reward => ({
  id: row.id,
  name: row.name,
  starCost: row.star_cost,
  archived: row.archived === 1,
  version: row.version,
});

const balance = (earned: number, spent: number, version: string): RewardBalance => ({
  earned,
  spent,
  available: Math.max(0, earned - spent),
  shortfall: Math.max(0, spent - earned),
  version,
});

function readAccount(row: AccountRow): MemberRewards {
  const current = balance(Number(row.earned), Number(row.spent), row.balance_version);

  const goal =
    row.reward_id === null
      ? null
      : {
          reward: readReward({
            id: row.reward_id,
            name: row.reward_name,
            star_cost: row.reward_cost,
            archived: row.reward_archived,
            version: row.reward_version,
          }),
          starsToGo: Math.max(0, row.reward_cost + current.shortfall - current.available),
        };

  return {
    memberId: row.member_id,
    memberName: row.member_name,
    memberIncarnation: row.incarnation,
    balance: current,
    goal,
    goalVersion: row.goal_version,
  };
}

const decodeReceipt = Schema.decodeEffect(Schema.fromJsonString(RewardReceipt));

const databaseUnavailable = () => new DatabaseUnavailable();

const makeRewardsStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const transact = rewardTransaction(sql);
  const rewards = sql(rewardsTable);
  const accounts = sql(rewardAccountsTable);
  const receipts = sql(rewardReceiptsTable);
  const members = sql(membersTable);
  const reviewableCompletions = liveRecognition(sql);

  const lookupReward = (id: string) =>
    sql<RewardRow>`SELECT id, name, star_cost, archived, version FROM ${rewards}
      WHERE id = ${id}`.pipe(
      Effect.map(([row]) => (row === undefined ? undefined : readReward(row))),
    );

  const list = () =>
    sql<RewardRow>`SELECT id, name, star_cost, archived, version FROM ${rewards}
      ORDER BY archived, id`.pipe(
      Effect.map((rows) => rows.map(readReward)),
      Effect.mapError(databaseUnavailable),
    );

  const readMember = (memberId: string) =>
    sql<AccountRow>`
      SELECT m.id AS member_id, m.name AS member_name, a.incarnation, a.balance_version, a.goal_version,
        r.id AS reward_id, r.name AS reward_name, r.star_cost AS reward_cost,
        r.archived AS reward_archived, r.version AS reward_version,
        (SELECT CAST(COUNT(*) AS TEXT) ${reviewableCompletions}
          AND r.member_id = m.id AND r.starred_at IS NOT NULL) AS earned,
        (SELECT CAST(COALESCE(SUM(h.star_cost), 0) AS TEXT)
          FROM ${receipts} h WHERE h.member_incarnation = a.incarnation) AS spent
      FROM ${members} m JOIN ${accounts} a ON a.member_id = m.id
      LEFT JOIN ${rewards} r ON r.id = a.reward_id
      WHERE m.id = ${memberId}`.pipe(
      Effect.map(([row]) => (row === undefined ? undefined : readAccount(row))),
    );

  const getMember = Effect.fn(
    function* (memberId: string) {
      const account = yield* readMember(memberId);

      return account ?? (yield* new NotFound({ id: memberId }));
    },
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const create = Effect.fn(
    function* ({ id, name, starCost }: typeof RewardCreate.Type) {
      const version = SecureRandom.uuidV4Unsafe();

      const [row] = yield* sql<RewardRow>`
        INSERT INTO ${rewards} (id, name, star_cost, archived, version)
        VALUES (${id}, ${name}, ${starCost}, 0, ${version})
        ON CONFLICT (id) DO NOTHING RETURNING id, name, star_cost, archived, version`;

      if (row === undefined) return yield* new Conflict({ id });

      yield* notify;

      return readReward(row);
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const changeReward = Effect.fn(
    function* (id: string, version: string, details?: Pick<Reward, "name" | "starCost">) {
      const reward = yield* lookupReward(id);

      if (reward === undefined) return yield* new NotFound({ id });

      if (reward.version !== version || reward.archived) return yield* new Conflict({ id });

      const updated = {
        id,
        name: details?.name ?? reward.name,
        starCost: details?.starCost ?? reward.starCost,
        archived: details === undefined,
        version: SecureRandom.uuidV4Unsafe(),
      };

      yield* sql`UPDATE ${rewards} SET name = ${updated.name}, star_cost = ${updated.starCost},
        archived = ${Number(updated.archived)}, version = ${updated.version} WHERE id = ${id}`;
      yield* notify;

      return updated;
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const setGoal = Effect.fn(
    function* (memberId: string, { goalVersion, reward }: RewardGoalWrite) {
      const account = yield* getMember(memberId);

      if (account.goalVersion !== goalVersion) return yield* new Conflict({ id: memberId });

      if (reward !== null) {
        const current = yield* lookupReward(reward.id);

        if (current?.version !== reward.version || current.archived)
          return yield* new RewardReviewChanged({ memberId, rewardId: reward.id });
      }

      if ((account.goal?.reward.id ?? null) === (reward?.id ?? null)) return account;

      yield* sql`UPDATE ${accounts} SET reward_id = ${reward?.id ?? null},
        goal_version = ${SecureRandom.uuidV4Unsafe()} WHERE member_id = ${memberId}`;
      yield* notify;

      return yield* getMember(memberId);
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  const history = (memberId?: string) =>
    sql<{ receipt: string }>`SELECT receipt FROM ${receipts}
      ${memberId === undefined ? sql`` : sql`WHERE member_id = ${memberId}`}
      ORDER BY redeemed_at_ms DESC, request_id`.pipe(
      Effect.flatMap((rows) => Effect.forEach(rows, ({ receipt }) => decodeReceipt(receipt))),
      Effect.catchTags({ SqlError: databaseUnavailable, SchemaError: Effect.die }),
    );

  const redeem = Effect.fn(
    function* ({
      requestId,
      memberId,
      rewardId,
      rewardVersion,
      balanceVersion,
      confirmed,
    }: RewardRedemption) {
      const request = JSON.stringify([
        memberId,
        rewardId,
        rewardVersion,
        balanceVersion,
        confirmed,
      ]);

      const [previous] = yield* sql<{ request: string; receipt: string }>`
        SELECT request, receipt FROM ${receipts} WHERE request_id = ${requestId}`;

      if (previous !== undefined) {
        if (previous.request !== request) return yield* new Conflict({ id: requestId });

        return yield* decodeReceipt(previous.receipt).pipe(Effect.orDie);
      }

      const account = yield* readMember(memberId);
      const reward = yield* lookupReward(rewardId);

      if (
        account?.balance.version !== balanceVersion ||
        reward?.version !== rewardVersion ||
        reward.archived
      )
        return yield* new RewardReviewChanged({ memberId, rewardId });

      const { earned, spent, available } = account.balance;

      if (available < reward.starCost)
        return yield* new InsufficientRewardStars({
          memberId,
          rewardId,
          available,
          starCost: reward.starCost,
        });

      const now = yield* Clock.currentTimeMillis;
      const version = SecureRandom.uuidV4Unsafe();

      const receipt: RewardReceipt = {
        requestId,
        memberId,
        memberName: account.memberName,
        memberIncarnation: account.memberIncarnation,
        rewardId,
        rewardName: reward.name,
        starCost: reward.starCost,
        redeemedAt: Temporal.Instant.fromEpochMilliseconds(now).toString(),
        balance: balance(earned, spent + reward.starCost, version),
      };

      yield* sql`INSERT INTO ${receipts} (request_id, member_id, member_incarnation,
        star_cost, redeemed_at_ms, request, receipt)
        VALUES (${requestId}, ${memberId}, ${account.memberIncarnation}, ${reward.starCost},
          ${now}, ${request}, ${JSON.stringify(receipt)})`;
      yield* sql`UPDATE ${accounts} SET balance_version = ${version} WHERE member_id = ${memberId}`;
      yield* notify;

      return receipt;
    },
    transact,
    Effect.catchTag("SqlError", databaseUnavailable),
  );

  return {
    list,
    create,
    update: (id: string, { version, ...details }: typeof RewardUpdate.Type) =>
      changeReward(id, version, details),
    archive: (id: string, version: string) => changeReward(id, version),
    getMember,
    setGoal,
    history,
    redeem,
  };
});

/** Reward catalog, member goals, live star balances and durable redemption receipts. */
export class RewardsStore extends Context.Service<
  RewardsStore,
  Effect.Success<typeof makeRewardsStore>
>()("@fridgedoor/server/RewardsStore") {
  static readonly layer = Layer.effect(this, makeRewardsStore);
}
