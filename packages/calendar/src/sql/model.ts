import { Schema } from "effect";
import type { TimeValue, OccurrencePatch, SeriesPatch } from "../model.ts";

/** Opaque nonempty revision token for optimistic concurrency checks. */
export const Version = Schema.String.check(Schema.isNonEmpty());

/** A stored value and the revision token to supply on a conditional write. */
export interface Versioned<A> {
  readonly value: A;
  readonly version: string;
}

/** Provider cursor, ETag and last sync timestamp. Null fields indicate that the corresponding value is unknown. */
export interface SyncState {
  readonly cursor: string | null;
  readonly etag: string | null;
  readonly lastSyncAt: string | null;
}

/** Persistence edit scoped to one original occurrence, its cancellation, the following series or the entire series. */
export type SeriesEdit =
  | { readonly scope: "this"; readonly recurrenceId: TimeValue; readonly patch: OccurrencePatch }
  | { readonly scope: "cancel"; readonly recurrenceId: TimeValue }
  | {
      readonly scope: "following";
      readonly recurrenceId: TimeValue;
      readonly patch: SeriesPatch;
      readonly newUid?: string;
    }
  | { readonly scope: "all"; readonly patch: SeriesPatch };

/** The specified calendar ID or event UID is absent. */
export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Schema.String },
) {}

/** An optimistic write used an obsolete revision token or tried to create an existing ID. */
export class StaleWrite extends Schema.TaggedError<StaleWrite, { readonly brand: unique symbol }>()(
  "StaleWrite",
  { id: Schema.String },
) {}
