import { Schema } from "effect";
import { Event, Override } from "../model.ts";
import type { TimeValue, OccurrencePatch, SeriesPatch } from "../model.ts";

/** Opaque nonempty revision token for optimistic concurrency checks. */
export const Version = Schema.String.check(Schema.isNonEmpty());

/** A stored value and the revision token to supply on a conditional write. */
export interface Versioned<A> {
  readonly value: A;
  readonly version: string;
}

/** Provider cursor, HTTP validators and last sync result. Null fields indicate unknown or absent values. */
export interface SyncState {
  readonly cursor: string | null;
  readonly etag: string | null;
  readonly lastSyncAt: string | null;
  readonly effectiveUrl?: string | null;
  readonly lastModified?: string | null;
  readonly lastError?: string | null;
  readonly failureCount?: number;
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

/** A mirrored provider master or single event. */
export const RemoteMaster = Schema.TaggedStruct("Master", {
  event: Event,
  overrides: Schema.optionalKey(Schema.Array(Override)),
});

/** A mirrored instance of a provider series, with a standalone event to show when its master is absent. */
export const RemoteInstance = Schema.TaggedStruct("Instance", {
  override: Override,
  standalone: Schema.optionalKey(Event),
});

/** A provider object mirrored into a calendar: a master or standalone event, or one instance of a series. */
export const RemoteEntry = Schema.Union([RemoteMaster, RemoteInstance]);

/** Decoded provider object content. */
export type RemoteEntry = typeof RemoteEntry.Type;

/** A provider object keyed by its provider ID. The series ID is the provider ID of the master, or the object's own ID for a master or single event. */
export interface RemoteItem {
  readonly id: string;
  readonly seriesId: string;
  readonly etag: string | null;
  readonly entry: RemoteEntry;
}

/** Provider changes applied atomically. With replace, the upserts are the complete set and every other mirrored object is removed. Removing a series ID also removes its instances. */
export interface RemoteChanges {
  readonly replace: boolean;
  readonly upserts: ReadonlyArray<RemoteItem>;
  readonly removals: ReadonlyArray<string>;
}

/** Where a mirrored provider object is stored in the calendar, with its provider ETag for conditional writes. A null UID means the object is not shown, as for a cancelled instance without a master. */
export interface RemotePlacement {
  readonly id: string;
  readonly seriesId: string;
  readonly uid: string | null;
  readonly recurrenceKey: string | null;
  readonly etag: string | null;
}
