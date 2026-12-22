import {
  AllowanceApproval,
  AllowanceCorrection,
  AllowanceCreditClearance,
  AllowanceCreditClearanceSource,
  AllowanceDecline,
  AllowanceCorrectionSource,
  AllowancePayment,
  AllowancePaymentSource,
  ChoreAllowanceSource,
  WeeklyAllowanceSource,
  type AllowanceAccount,
  type AllowanceCandidate,
  type AllowanceChore,
  type AllowanceEntry,
  type AllowanceReceipt,
} from "@fridgedoor/domain/allowances";
import { AllowanceReviewRequired, Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Case } from "effect/ui/testing";
import { AllowanceSettings } from "../../src/allowances/allowance-settings.ts";

export const allowanceProps = { locale: "en-US", wall: false, timeZone: "America/Los_Angeles" };

const initial: AllowanceAccount = {
  memberId: "ada",
  memberName: "Ada Rose",
  memberIncarnation: "member-ada",
  balanceMinor: 250,
  balanceVersion: "balance-1",
  weekly: {
    amountMinor: 500,
    effectiveFrom: "2026-12-14",
    nextEffectiveFrom: "2026-12-28",
    nextPayableFrom: "2027-01-04",
    timeZone: "UTC",
    version: "weekly-1",
  },
};

export const longChore = "Put away the dishes and wipe down the kitchen counter";

const chore = ChoreAllowanceSource.make({
  taskId: "dishes",
  taskTitle: longChore,
  occurrenceKey: "once",
  completedAt: "2026-12-21T05:00:00Z",
  partOfDay: "evening",
  completionTimeZone: "America/Los_Angeles",
});

const candidates: readonly AllowanceCandidate[] = [
  {
    id: "week",
    version: "week-1",
    amountMinor: 500,
    source: WeeklyAllowanceSource.make({ weekStart: "2026-12-14", timeZone: "UTC" }),
  },
  { id: "dishes", version: "dishes-1", amountMinor: 250, source: chore },
  {
    id: "dishes-back",
    version: "dishes-back-1",
    amountMinor: 250,
    source: ChoreAllowanceSource.make({
      ...chore,
      taskId: "dishes-back",
      completionTimeZone: "Asia/Tokyo",
      completedAt: "2026-12-21T06:30:00Z",
    }),
  },
];

const previous: AllowanceEntry = {
  id: "previous-entry",
  memberId: initial.memberId,
  memberName: "Ada Morgan",
  memberIncarnation: "prior-member",
  amountMinor: -250,
  recordedAt: "2026-12-18T17:00:00Z",
  source: AllowancePaymentSource.make({}),
};

const decodeApproval = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceApproval));

const decodePayment = Schema.decodeUnknownSync(Schema.fromJsonString(AllowancePayment));

const decodeDecline = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceDecline));

const decodeClearance = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceCreditClearance));

const decodeCorrection = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceCorrection));

const decodeRate = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      amountMinor: Schema.Int,
      version: Schema.String,
    }),
  ),
);

type FixtureResponse =
  | Readonly<Record<string, Schema.Json>>
  | AllowanceReviewRequired
  | Conflict
  | DatabaseUnavailable;

export function allowanceFixture(
  options: {
    readonly empty?: boolean;
    readonly unavailable?: boolean;
    readonly disableOnly?: boolean;
    readonly requireBonusReview?: boolean;
  } = {},
) {
  const state = {
    account: initial,
    candidates: [...candidates],
    entries: [previous],
    chore: {
      taskId: "dishes",
      taskTitle: longChore,
      assigneeNames: options.disableOnly ? [] : [initial.memberName],
      partsOfDay: ["evening"],
      eligible: options.disableOnly !== true,
      amountMinor: 250,
      version: "rule-1",
    } satisfies AllowanceChore,
    loseReply: false,
    rejectWrite: false,
    unavailable: options.unavailable === true,
  };

  const writes: string[] = [];
  const replies = new Map<string, AllowanceReceipt>();
  let stream: ReadableStreamDefaultController<Uint8Array> | undefined;

  const changed = () => stream?.enqueue(new TextEncoder().encode('data: "changed"\n\n'));

  const client = HttpClient.make((request, url) =>
    Effect.sync(() => {
      const respond = (response: Response) => HttpClientResponse.fromWeb(request, response);

      const json = (payload: FixtureResponse, status = 200) =>
        respond(Response.json(payload, { status }));

      const body = Predicate.isTagged(request.body, "Uint8Array")
        ? new TextDecoder().decode(request.body.body)
        : "";

      if (url.pathname === "/api/changes") {
        return respond(
          new Response(
            new ReadableStream({
              start: (controller) => {
                stream = controller;
              },
              cancel: () => {
                stream = undefined;
              },
            }),
            { headers: { "content-type": "text/event-stream" } },
          ),
        );
      }

      if (state.unavailable) return json(new DatabaseUnavailable(), 503);

      if (url.pathname === "/api/allowances")
        return json({
          accounts: options.empty ? [] : [state.account],
          chores: options.empty ? [] : [state.chore],
        });

      if (url.pathname === "/api/allowances/ada/review")
        return json({ account: state.account, candidates: state.candidates });

      if (url.pathname === "/api/allowance-history") return json({ entries: state.entries });

      writes.push(body);

      if (state.rejectWrite) return json({ message: "Invalid request" }, 400);
      const saved = replies.get(body);

      if (saved !== undefined) return json(saved);

      let draftIndex = state.entries.length;

      const draft = (source: AllowanceEntry["source"], amountMinor: number): AllowanceEntry => ({
        id: `entry-${draftIndex++}`,
        memberId: initial.memberId,
        memberName: initial.memberName,
        memberIncarnation: initial.memberIncarnation,
        recordedAt: "2026-12-22T05:00:00Z",
        source,
        amountMinor,
      });

      const record = (requestId: string, ...entries: readonly AllowanceEntry[]) => {
        state.entries.unshift(...entries);
        state.account = {
          ...state.account,
          balanceMinor:
            state.account.balanceMinor + entries.reduce((sum, entry) => sum + entry.amountMinor, 0),
          balanceVersion: requestId,
        };
        const receipt = { requestId, entries, balanceMinor: state.account.balanceMinor };
        replies.set(body, receipt);

        return state.loseReply ? json(new DatabaseUnavailable(), 503) : json(receipt);
      };

      switch (url.pathname) {
        case "/api/allowances/ada/weekly": {
          const { amountMinor, version } = decodeRate(body);

          if (version !== state.account.weekly.version)
            return json(new Conflict({ id: initial.memberId }), 409);

          state.account = {
            ...state.account,
            weekly: {
              ...state.account.weekly,
              amountMinor,
              effectiveFrom: "2026-12-28",
              version: `week-${writes.length}`,
            },
          };

          return json(state.account);
        }

        case "/api/allowance-chores/dishes": {
          const { amountMinor, version } = decodeRate(body);

          if (version !== state.chore.version)
            return json(new Conflict({ id: state.chore.taskId }), 409);

          if (options.requireBonusReview && amountMinor === 0)
            return json(
              new AllowanceReviewRequired({ id: state.chore.taskId, memberId: initial.memberId }),
              409,
            );

          state.chore = { ...state.chore, amountMinor, version: `rule-${writes.length + 1}` };

          return json(state.chore);
        }

        case "/api/allowance-approvals":
        case "/api/allowance-declines": {
          const decline =
            url.pathname === "/api/allowance-declines" ? decodeDecline(body) : undefined;

          const { requestId, selections } = decline ?? decodeApproval(body);
          const entries: AllowanceEntry[] = [];

          for (const selection of selections) {
            const candidate = state.candidates.find(
              (value) => value.id === selection.id && value.version === selection.version,
            );

            if (candidate === undefined) return json(new Conflict({ id: initial.memberId }), 409);

            const earning = draft(candidate.source, candidate.amountMinor);

            if (decline === undefined) {
              entries.push(earning);
            } else {
              const metadata = { reason: decline.reason, earningEntryId: earning.id };

              const offset = draft(
                AllowanceCorrectionSource.make({ entryId: earning.id, reason: decline.reason }),
                -earning.amountMinor,
              );

              entries.push({ ...earning, decline: metadata }, { ...offset, decline: metadata });
            }
          }

          state.candidates = state.candidates.filter(
            ({ id }) => !selections.some((selection) => selection.id === id),
          );

          return record(requestId, ...entries);
        }

        case "/api/allowance-credit-clearances": {
          const { requestId, balanceVersion, amountMinor, reason } = decodeClearance(body);

          if (
            balanceVersion !== state.account.balanceVersion ||
            -amountMinor !== state.account.balanceMinor
          ) {
            return json(new Conflict({ id: initial.memberId }), 409);
          }

          return record(
            requestId,
            draft(AllowanceCreditClearanceSource.make({ reason }), amountMinor),
          );
        }

        case "/api/allowance-payments": {
          const { requestId, balanceVersion, amountMinor } = decodePayment(body);

          if (
            balanceVersion !== state.account.balanceVersion ||
            amountMinor !== state.account.balanceMinor
          ) {
            return json(new Conflict({ id: initial.memberId }), 409);
          }

          return record(requestId, draft(AllowancePaymentSource.make({}), -amountMinor));
        }

        case "/api/allowance-corrections": {
          const { requestId, entryId, reason } = decodeCorrection(body);
          const existing = state.entries.find(({ id }) => id === entryId);

          if (
            existing === undefined ||
            existing.memberIncarnation !== state.account.memberIncarnation ||
            state.entries.some(
              ({ source }) =>
                Predicate.isTagged(source, "Correction") && source.entryId === entryId,
            )
          ) {
            return json(new Conflict({ id: entryId }), 409);
          }

          return record(
            requestId,
            draft(AllowanceCorrectionSource.make({ entryId, reason }), -existing.amountMinor),
          );
        }

        default:
          return respond(new Response(null, { status: 404 }));
      }
    }),
  ).pipe(HttpClient.mapRequest(HttpClientRequest.prependUrl("http://localhost")));

  return { state, writes, changed, layer: Layer.succeed(HttpClient.HttpClient, client) };
}

export const AllowanceSettingsCases = Case.make(AllowanceSettings, {
  household: {
    props: allowanceProps,
    layer: Layer.unwrap(Effect.sync(() => allowanceFixture().layer)),
  },
  empty: {
    props: allowanceProps,
    layer: Layer.unwrap(Effect.sync(() => allowanceFixture({ empty: true }).layer)),
  },
  disableOnly: {
    props: allowanceProps,
    layer: Layer.unwrap(Effect.sync(() => allowanceFixture({ disableOnly: true }).layer)),
  },
  unavailable: {
    props: allowanceProps,
    layer: Layer.unwrap(Effect.sync(() => allowanceFixture({ unavailable: true }).layer)),
  },
});
