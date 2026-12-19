import { Schema } from "effect";

/** The revision used for board actions, including during a background check. */
export const ZoneReview = Schema.Struct({ version: Schema.Natural, confirmed: Schema.Boolean });

export const RejectedZone = Schema.Struct({
  timeZone: Schema.String,
  version: Schema.optional(Schema.Natural),
});

/** Standalone boards have only a zone name. The app also knows when a peer has reset it. */
export function zoneReviewBlocked(
  rejected: typeof RejectedZone.Type | null,
  {
    timeZone,
    zoneReview,
  }: { readonly timeZone: string; readonly zoneReview?: typeof ZoneReview.Type | undefined },
) {
  if (rejected === null) return false;

  if (zoneReview === undefined || rejected.version === undefined)
    return rejected.timeZone === timeZone;

  return !zoneReview.confirmed || zoneReview.version <= rejected.version;
}
