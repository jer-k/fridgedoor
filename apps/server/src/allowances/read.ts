import {
  AllowanceEntry,
  ChoreAllowanceSource,
  WeeklyAllowanceSource,
  type AllowanceAccount,
  type AllowanceCandidate,
  type AllowanceChore,
} from "@fridgedoor/domain/allowances";
import { NotFound } from "@fridgedoor/domain/shared";
import { TaskDetails, type PartOfDay } from "@fridgedoor/domain/tasks";
import { Clock, Effect, Schema } from "effect";
import type { SqlClient, Statement } from "effect/sql";
import {
  householdTimeZoneTable,
  membersTable,
  taskAssigneesTable,
  tasksTable,
} from "../migrations/index.ts";
import { ensureAccounts } from "./accounts.ts";
import { liveRecognition } from "../tasks/recognition.ts";
import {
  allowanceAccountsTable,
  allowanceChoresTable,
  allowanceEntriesTable,
  allowanceOffersTable,
  allowanceRatesTable,
} from "./migration.ts";

interface AccountRow {
  readonly id: string;
  readonly name: string;
  readonly member_version: string;
  readonly incarnation: string;
  readonly ledger_version: string;
  readonly time_zone: string | null;
  readonly default_zone: string | null;
  readonly balance: number | string | bigint | null;
}

interface RateRow {
  readonly effective_from: string;
  readonly amount_minor: number;
  readonly version: string;
}

interface ChoreRow {
  readonly id: string;
  readonly data: string;
  readonly task_version: string;
  readonly task_incarnation: string;
  readonly rule_version: string | null;
  readonly amount_minor: number | null;
  readonly assignee_name: string | null;
  readonly assignee_version: string | null;
}

interface OfferRow {
  readonly id: string;
  readonly task_id: string;
  readonly occurrence_key: string;
  readonly part_of_day: PartOfDay | "";
  readonly task_title: string;
  readonly completed_at: string;
  readonly completion_zone: string | null;
  readonly completion_version: string;
  readonly amount_minor: number;
}

const decodeTask = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      title: TaskDetails.fields.title,
      completion: TaskDetails.fields.completion,
      partsOfDay: TaskDetails.fields.partsOfDay,
    }),
  ),
);

export const decodeEntry = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceEntry));

const asChores = (rows: ReadonlyArray<ChoreRow>): AllowanceChore[] => {
  const result: AllowanceChore[] = [];

  for (const group of Map.groupBy(rows, (row) => row.id).values()) {
    const [row] = group;

    if (row === undefined) continue;
    const task = decodeTask(row.data);

    const assigneeNames = group.flatMap(({ assignee_name }) =>
      assignee_name === null ? [] : [assignee_name],
    );

    result.push({
      taskId: row.id,
      taskTitle: task.title,
      assigneeNames,
      partsOfDay: task.partsOfDay,
      eligible: task.completion === "each" && assigneeNames.length > 0,
      version: JSON.stringify([
        row.task_incarnation,
        row.task_version,
        row.rule_version,
        group.map(({ assignee_version }) => assignee_version),
      ]),
      amountMinor: row.amount_minor ?? 0,
    });
  }

  return result;
};

const asAccount = (row: AccountRow, now: number, latest?: RateRow): AllowanceAccount => {
  const timeZone = row.time_zone ?? row.default_zone ?? "UTC";
  const next = weekStart(now, timeZone).add({ weeks: 1 });
  const nextEffectiveFrom = next.toString();

  return {
    memberId: row.id,
    memberName: row.name,
    memberIncarnation: row.incarnation,
    balanceMinor: Number(row.balance ?? 0),
    balanceVersion: JSON.stringify([row.member_version, row.ledger_version]),
    weekly: {
      timeZone,
      amountMinor: latest?.amount_minor ?? 0,
      effectiveFrom: latest?.effective_from ?? null,
      nextEffectiveFrom,
      nextPayableFrom: next.add({ weeks: 1 }).toString(),
      version: JSON.stringify([
        row.member_version,
        latest?.version ?? null,
        timeZone,
        nextEffectiveFrom,
      ]),
    },
  };
};

/** The Monday starting the local week containing the supplied time. */
export function weekStart(at: number, timeZone: string) {
  const today = Temporal.Instant.fromEpochMilliseconds(at)
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();

  return today.subtract({ days: today.dayOfWeek - 1 });
}

function weeklyCandidates(
  account: AllowanceAccount,
  rates: ReadonlyArray<RateRow>,
  end: Temporal.PlainDate,
  posted: ReadonlySet<string>,
) {
  const offers: AllowanceCandidate[] = [];

  for (const [index, rate] of rates.entries()) {
    if (rate.amount_minor === 0) continue;
    const next = rates[index + 1];
    const stop = next ? Temporal.PlainDate.from(next.effective_from) : end;

    for (
      let week = Temporal.PlainDate.from(rate.effective_from);
      Temporal.PlainDate.compare(week, stop) < 0 && Temporal.PlainDate.compare(week, end) < 0;
      week = week.add({ weeks: 1 })
    ) {
      const date = week.toString();
      const id = JSON.stringify(["Weekly", account.memberIncarnation, date]);

      if (posted.has(id)) continue;

      offers.push({
        id,
        version: rate.version,
        amountMinor: rate.amount_minor,
        source: WeeklyAllowanceSource.make({ weekStart: date, timeZone: account.weekly.timeZone }),
      });
    }
  }

  return offers;
}

export function allowanceReads(sql: SqlClient.SqlClient) {
  const members = sql(membersTable);
  const accounts = sql(allowanceAccountsTable);
  const rates = sql(allowanceRatesTable);
  const chores = sql(allowanceChoresTable);
  const offers = sql(allowanceOffersTable);
  const entries = sql(allowanceEntriesTable);

  const accountRows = (filter: Statement.Fragment) => sql<AccountRow>`
    SELECT m.id, m.name, m.version AS member_version, a.incarnation, a.ledger_version,
      a.time_zone, z.time_zone AS default_zone,
      (SELECT SUM(amount_minor) FROM ${entries} WHERE member_incarnation = a.incarnation) AS balance
    FROM ${accounts} a JOIN ${members} m ON m.id = a.member_id
    CROSS JOIN ${sql(householdTimeZoneTable)} z ${filter}
    ORDER BY m.name, m.id
  `;

  const ratesFor = (incarnation: string) => sql<RateRow>`
    SELECT effective_from, amount_minor, version FROM ${rates}
    WHERE member_incarnation = ${incarnation} ORDER BY effective_from
  `;

  const readAccount = Effect.fn(function* (id: string) {
    yield* ensureAccounts(sql, sql`m.id = ${id}`);
    const [row] = yield* accountRows(sql`WHERE m.id = ${id}`);

    if (row === undefined) return yield* new NotFound({ id });
    const schedule = yield* ratesFor(row.incarnation);

    const now = yield* Clock.currentTimeMillis;

    return { row, schedule, now, account: asAccount(row, now, schedule.at(-1)) };
  });

  const choreRows = (filter: Statement.Fragment) => sql<ChoreRow>`
    SELECT t.id, t.data, t.version AS task_version, t.incarnation AS task_incarnation, c.version AS rule_version, c.amount_minor,
      m.name AS assignee_name, m.version AS assignee_version
    FROM ${sql(tasksTable)} t LEFT JOIN ${chores} c ON c.task_id = t.id
    LEFT JOIN ${sql(taskAssigneesTable)} a ON a.task_id = t.id
    LEFT JOIN ${members} m ON m.id = a.member_id
    ${filter} ORDER BY t.id, a.position
  `;

  const getChore = Effect.fn(function* (id: string) {
    const [row] = asChores(yield* choreRows(sql`WHERE t.id = ${id}`));

    if (row === undefined) return yield* new NotFound({ id });

    return row;
  });

  const list = Effect.fn(function* () {
    yield* ensureAccounts(sql, sql`1 = 1`);
    const rows = yield* accountRows(sql``);

    const latestRates = yield* sql<RateRow & { readonly member_incarnation: string }>`
      SELECT r.member_incarnation, r.effective_from, r.amount_minor, r.version FROM ${rates} r
      WHERE NOT EXISTS (SELECT 1 FROM ${rates} newer WHERE newer.member_incarnation = r.member_incarnation
        AND newer.effective_from > r.effective_from)
    `;

    const byMember = new Map(latestRates.map((row) => [row.member_incarnation, row]));
    const rules = yield* choreRows(sql``);
    const now = yield* Clock.currentTimeMillis;

    return {
      accounts: rows.map((row) => asAccount(row, now, byMember.get(row.incarnation))),
      chores: asChores(rules).filter((rule) => rule.eligible || rule.amountMinor > 0),
    };
  });

  const candidates = Effect.fn(function* (current: Effect.Success<ReturnType<typeof readAccount>>) {
    const { row, account, schedule, now } = current;

    const posted = yield* sql<{ readonly earning_id: string }>`
      SELECT earning_id FROM ${entries}
      WHERE member_incarnation = ${row.incarnation} AND earning_id IS NOT NULL
    `;

    const postedIds = new Set(posted.map((entry) => entry.earning_id));

    const weekly = weeklyCandidates(
      account,
      schedule,
      weekStart(now, account.weekly.timeZone),
      postedIds,
    );

    const live = sql`SELECT r.task_id, r.occurrence_key, r.part_of_day, r.completion_version
      ${liveRecognition(sql)} AND r.member_id = ${row.id}`;

    const choresDue = yield* sql<OfferRow>`
      SELECT o.id, c.task_id, o.occurrence_key, o.part_of_day, o.task_title, o.completed_at,
        o.completion_version, o.completion_zone, o.amount_minor
      FROM ${offers} o JOIN ${chores} c ON c.incarnation = o.task_incarnation
      JOIN (${live}) r ON r.task_id = c.task_id AND r.occurrence_key = o.occurrence_key
        AND r.part_of_day = o.part_of_day AND r.completion_version = o.completion_version
      WHERE o.member_incarnation = ${row.incarnation}
      ORDER BY o.completed_at, o.id
    `;

    const bonus = choresDue
      .filter((offer) => !postedIds.has(offer.id))
      .map((offer): AllowanceCandidate => {
        const completion = {
          taskId: offer.task_id,
          taskTitle: offer.task_title,
          occurrenceKey: offer.occurrence_key,
          partOfDay: offer.part_of_day === "" ? null : offer.part_of_day,
          completedAt: offer.completed_at,
        };

        return {
          id: offer.id,
          version: offer.completion_version,
          amountMinor: offer.amount_minor,
          source: ChoreAllowanceSource.make(
            offer.completion_zone === null
              ? completion
              : { ...completion, completionTimeZone: offer.completion_zone },
          ),
        };
      });

    return [...weekly, ...bonus].map((candidate) => ({
      ...candidate,
      version: JSON.stringify([candidate.version, row.member_version]),
    }));
  });

  const history = (memberId?: string) => {
    const filter = memberId === undefined ? sql`` : sql`WHERE member_id = ${memberId}`;

    return sql<{ readonly data: string }>`SELECT data FROM ${entries} ${filter}
      ORDER BY recorded_at_ms DESC, id DESC`.pipe(
      Effect.map((rows) => ({ entries: rows.map((row) => decodeEntry(row.data)) })),
    );
  };

  return { list, readAccount, getChore, candidates, history };
}
