import {
  AllowanceApproval,
  AllowanceCorrection,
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
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Effect, Layer, Predicate, Schema } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { Case } from "effect/ui/testing";
import { AllowanceSettings } from "../../src/allowances/allowance-settings.ts";

export const allowanceProps = { locale: "en-US", wall: false };

const initial: AllowanceAccount = {
  memberId: "ada",
  memberName: "Ada Rose",
  memberIncarnation: "member-ada",
  balanceMinor: 250,
  balanceVersion: "balance-1",
  weekly: { amountMinor: 500, effectiveFrom: "2026-12-14", timeZone: "UTC", version: "weekly-1" },
};

export const longChore = "Put away the dishes and wipe down the kitchen counter";

const chore = ChoreAllowanceSource.make({
  taskId: "dishes",
  taskTitle: longChore,
  occurrenceKey: "once",
  completedAt: "2026-12-21T05:00:00Z",
  partOfDay: "evening",
});

const candidates: readonly AllowanceCandidate[] = [
  {
    id: "week",
    version: "week-1",
    amountMinor: 500,
    source: WeeklyAllowanceSource.make({ weekStart: "2026-12-14", timeZone: "UTC" }),
  },
  { id: "dishes", version: "dishes-1", amountMinor: 150, source: chore },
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

const decodeCorrection = Schema.decodeUnknownSync(Schema.fromJsonString(AllowanceCorrection));

const decodeRate = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      amountMinor: Schema.Int,
      version: Schema.String,
    }),
  ),
);

type FixtureResponse = Readonly<Record<string, Schema.Json>> | Conflict | DatabaseUnavailable;

export function allowanceFixture(
  options: { readonly empty?: boolean; readonly unavailable?: boolean } = {},
) {
  const state = {
    account: initial,
    candidates: [...candidates],
    entries: [previous],
    chore: {
      taskId: "dishes",
      taskTitle: longChore,
      eligible: true,
      amountMinor: 150,
      version: "rule-1",
    } satisfies AllowanceChore,
    loseReply: false,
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
      const saved = replies.get(body);

      if (saved !== undefined) return json(saved);

      const draft = (source: AllowanceEntry["source"], amountMinor: number): AllowanceEntry => ({
        id: `entry-${state.entries.length}`,
        memberId: initial.memberId,
        memberName: initial.memberName,
        memberIncarnation: initial.memberIncarnation,
        recordedAt: "2026-12-22T05:00:00Z",
        source,
        amountMinor,
      });

      const record = (requestId: string, entry: AllowanceEntry) => {
        state.entries.unshift(entry);
        state.account = {
          ...state.account,
          balanceMinor: state.account.balanceMinor + entry.amountMinor,
          balanceVersion: requestId,
        };
        const receipt = { requestId, entries: [entry], balanceMinor: state.account.balanceMinor };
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

          state.chore = { ...state.chore, amountMinor, version: `rule-${writes.length + 1}` };

          return json(state.chore);
        }

        case "/api/allowance-approvals": {
          const { requestId, selections } = decodeApproval(body);
          const selected = selections[0];

          const candidate = state.candidates.find(
            (value) => value.id === selected?.id && value.version === selected.version,
          );

          if (candidate === undefined) return json(new Conflict({ id: initial.memberId }), 409);

          state.candidates = state.candidates.filter(({ id }) => id !== candidate.id);

          return record(requestId, draft(candidate.source, candidate.amountMinor));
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

          if (existing === undefined) return json(new Conflict({ id: entryId }), 409);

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
  unavailable: {
    props: allowanceProps,
    layer: Layer.unwrap(Effect.sync(() => allowanceFixture({ unavailable: true }).layer)),
  },
});
