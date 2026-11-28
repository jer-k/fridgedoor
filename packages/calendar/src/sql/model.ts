import { Schema } from "effect";
import type { TimeValue, OccurrencePatch, SeriesPatch } from "../model.ts";

export const Version = Schema.String.check(Schema.isNonEmpty());

export interface Versioned<A> {
  readonly value: A;
  readonly version: string;
}

export interface SyncState {
  readonly cursor: string | null;
  readonly etag: string | null;
  readonly lastSyncAt: string | null;
}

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

export class NotFound extends Schema.TaggedError<NotFound, { readonly brand: unique symbol }>()(
  "NotFound",
  { id: Schema.String },
) {}

export class StaleWrite extends Schema.TaggedError<StaleWrite, { readonly brand: unique symbol }>()(
  "StaleWrite",
  { id: Schema.String },
) {}
