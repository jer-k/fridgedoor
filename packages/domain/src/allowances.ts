import { DateString, TimeZone } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import {
  HttpApi,
  HttpApiMiddleware,
  HttpApiEndpoint,
  HttpApiGroup,
  HttpApiSchema,
} from "effect/http-api";
import {
  AllowanceReviewRequired,
  Conflict,
  DatabaseUnavailable,
  Id,
  NotFound,
  Version,
} from "./shared.ts";
import { PartOfDay } from "./tasks.ts";

const limit = 2_147_483_647;

const rate = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: limit }));

const reason = Schema.Trimmed.check(Schema.isBetweenLength(1, 240));

const requestId = Schema.String.check(Schema.isUUID(), Schema.isLowercased());

const confirmed = { requestId, confirmed: Schema.Literal(true) };

/** A Monday-start week in its saved scheduling zone. */
export const WeeklyAllowanceSource = Schema.TaggedStruct("Weekly", {
  weekStart: DateString,
  timeZone: TimeZone,
});

/** The title, slot and completion instant captured for a chore bonus. Older records can lack a board zone. */
export const ChoreAllowanceSource = Schema.TaggedStruct("Chore", {
  taskId: Id,
  taskTitle: Schema.String,
  occurrenceKey: Id,
  partOfDay: Schema.NullOr(PartOfDay),
  completedAt: Schema.String,
  completionTimeZone: Schema.optionalKey(TimeZone),
});

const earningSource = Schema.Union([WeeklyAllowanceSource, ChoreAllowanceSource]);

/** A record of a payment made outside fridgedoor. */
export const AllowancePaymentSource = Schema.TaggedStruct("Payment", {});

/** A reversal linked to its original entry. */
export const AllowanceCorrectionSource = Schema.TaggedStruct("Correction", { entryId: Id, reason });

/** A credit cleared by the household with a recorded reason. */
export const AllowanceCreditClearanceSource = Schema.TaggedStruct("CreditCleared", { reason });

const entrySource = Schema.Union([
  WeeklyAllowanceSource,
  ChoreAllowanceSource,
  AllowancePaymentSource,
  AllowanceCorrectionSource,
  AllowanceCreditClearanceSource,
]);

/** A closed week or live personal chore completion with a fixed amount and review revision. */
export const AllowanceCandidate = Schema.Struct({
  id: Id,
  version: Version,
  amountMinor: rate,
  source: earningSource,
});

/** A decoded review candidate. */
export type AllowanceCandidate = typeof AllowanceCandidate.Type;

/** A posted earning, offline payment record, or correction. Positive amounts increase the amount owed. */
export const AllowanceEntry = Schema.Struct({
  id: Id,
  memberId: Id,
  memberName: Schema.String,
  memberIncarnation: Version,
  amountMinor: Schema.Int,
  recordedAt: Schema.String,
  source: entrySource,
  decline: Schema.optionalKey(Schema.Struct({ reason, earningEntryId: Id })),
});

/** A decoded immutable ledger entry. */
export type AllowanceEntry = typeof AllowanceEntry.Type;

/** A member's current balance and most recently saved weekly rate. */
export const AllowanceAccount = Schema.Struct({
  memberId: Id,
  memberName: Schema.String,
  memberIncarnation: Version,
  balanceMinor: Schema.Int,
  balanceVersion: Version,
  weekly: Schema.Struct({
    amountMinor: rate,
    effectiveFrom: Schema.NullOr(DateString),
    nextEffectiveFrom: DateString,
    nextPayableFrom: DateString,
    timeZone: TimeZone,
    version: Version,
  }),
});

/** A decoded account including its two independent review versions. */
export type AllowanceAccount = typeof AllowanceAccount.Type;

/** The selected chore's bonus settings. Only personal slots are eligible. */
export const AllowanceChore = Schema.Struct({
  taskId: Id,
  taskTitle: Schema.String,
  assigneeNames: Schema.Array(Schema.String),
  partsOfDay: Schema.Array(PartOfDay),
  eligible: Schema.Boolean,
  amountMinor: rate,
  version: Version,
});

/** A decoded chore bonus setting. */
export type AllowanceChore = typeof AllowanceChore.Type;

const rateWrite = Schema.Struct({ amountMinor: rate, version: Version });

const selection = Schema.Struct({ id: Id, version: Version });

/** Confirm the exact earnings reviewed for one member. */
export const AllowanceApproval = Schema.Struct({
  ...confirmed,
  memberId: Id,
  selections: Schema.Array(selection).check(Schema.isBetweenLength(1, 50)),
});

/** Record the whole reviewed positive balance as paid outside fridgedoor. */
export const AllowancePayment = Schema.Struct({
  ...confirmed,
  memberId: Id,
  balanceVersion: Version,
  amountMinor: Schema.Int.check(
    Schema.isGreaterThan(0),
    Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
  ),
});

/** Resolve the exact reviewed earnings as declined, with one reason for the selection. */
export const AllowanceDecline = Schema.Struct({ ...AllowanceApproval.fields, reason });

/** Clear the full reviewed credit in the ledger. The amount is its positive magnitude. */
export const AllowanceCreditClearance = Schema.Struct({ ...AllowancePayment.fields, reason });

/** Reverse an eligible ledger entry by adding a compensating entry. */
export const AllowanceCorrection = Schema.Struct({ ...confirmed, entryId: Id, reason });

/** The original durable result of a confirmed write, returned on an exact retry. */
export const AllowanceReceipt = Schema.Struct({
  requestId,
  entries: Schema.Array(AllowanceEntry),
  balanceMinor: Schema.Int,
});

/** A decoded posting receipt. */
export type AllowanceReceipt = typeof AllowanceReceipt.Type;

const conflict = Conflict.pipe(HttpApiSchema.status(409));

const missing = NotFound.pipe(HttpApiSchema.status(404));

const unavailable = DatabaseUnavailable.pipe(HttpApiSchema.status(503));

const writeErrors = [conflict, missing, unavailable] as const;

const strict = { onExcessProperty: "error", reportInput: false } as const;

/** Prevent caching allowance reviews, balances and immutable receipt details on shared displays. */
export class AllowanceResponsePolicy extends HttpApiMiddleware.Service<AllowanceResponsePolicy>()(
  "fridgedoor/AllowanceResponsePolicy",
) {}

/** Household allowance settings, review and append-only bookkeeping. */
export class AllowancesGroup extends HttpApiGroup.make("allowances").add(
  HttpApiEndpoint.get("list", "/api/allowances", {
    success: Schema.Struct({
      accounts: Schema.Array(AllowanceAccount),
      chores: Schema.Array(AllowanceChore),
    }),
    error: unavailable,
  }).middleware(AllowanceResponsePolicy),
  HttpApiEndpoint.get("review", "/api/allowances/:memberId/review", {
    params: { memberId: Id },
    success: Schema.Struct({
      account: AllowanceAccount,
      candidates: Schema.Array(AllowanceCandidate),
    }),
    error: [missing, unavailable],
  }).middleware(AllowanceResponsePolicy),
  HttpApiEndpoint.get("history", "/api/allowance-history", {
    query: Schema.Struct({ memberId: Schema.optionalKey(Id) }),
    success: Schema.Struct({ entries: Schema.Array(AllowanceEntry) }),
    error: unavailable,
  }).middleware(AllowanceResponsePolicy),
  HttpApiEndpoint.put("setWeekly", "/api/allowances/:memberId/weekly", {
    params: { memberId: Id },
    payload: rateWrite,
    success: AllowanceAccount,
    error: writeErrors,
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.put("setChore", "/api/allowance-chores/:taskId", {
    params: { taskId: Id },
    payload: rateWrite,
    success: AllowanceChore,
    error: [...writeErrors, AllowanceReviewRequired.pipe(HttpApiSchema.status(409))],
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.post("approve", "/api/allowance-approvals", {
    payload: AllowanceApproval,
    success: AllowanceReceipt,
    error: writeErrors,
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.post("markPaid", "/api/allowance-payments", {
    payload: AllowancePayment,
    success: AllowanceReceipt,
    error: writeErrors,
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.post("decline", "/api/allowance-declines", {
    payload: AllowanceDecline,
    success: AllowanceReceipt,
    error: writeErrors,
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.post("clearCredit", "/api/allowance-credit-clearances", {
    payload: AllowanceCreditClearance,
    success: AllowanceReceipt,
    error: writeErrors,
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
  HttpApiEndpoint.post("correct", "/api/allowance-corrections", {
    payload: AllowanceCorrection,
    success: AllowanceReceipt,
    error: writeErrors,
  })
    .middleware(AllowanceResponsePolicy)
    .annotate(HttpApi.PayloadParseOptions, strict),
) {}
