import { editAll, editFollowing, editOccurrence, expand } from "@fridgedoor/calendar";
import {
  instant,
  Occurrence,
  Override,
  recurrenceKey,
  TimeValue,
  type Event,
  type OccurrencePatch,
} from "@fridgedoor/calendar/model";
import type { EditSeries, StoredEvent } from "@fridgedoor/domain/calendar";
import { Result, Schema, type Types } from "effect";
import { buildEvent, draftFromEvent, sameTiming, type EventDraft } from "./event-draft.ts";
import { seriesScheduleAnchor, type SeriesEditScope } from "./series-edit.ts";

type Stored = typeof StoredEvent.Type;

/** Find the effective instance of a real original slot in the current master. */
export function seriesOccurrence(stored: Stored, recurrenceId: TimeValue, timeZone: string) {
  const { event, overrides } = stored.value;
  const key = recurrenceKey(recurrenceId);
  const slot = editOccurrence(event, [], recurrenceId, {}, { timeZone });

  if (
    Result.isFailure(slot) ||
    slot.success.overrides.every((entry) => recurrenceKey(entry.recurrenceId) !== key)
  ) {
    return undefined;
  }

  const exception = overrides.find((entry) => recurrenceKey(entry.recurrenceId) === key);
  const from = instant(exception?.patch?.start ?? recurrenceId, timeZone);
  const result = expand(event, overrides, { from, to: from.add({ seconds: 1 }), timeZone });

  return Result.isSuccess(result)
    ? result.success.find((entry) => recurrenceKey(entry.recurrenceId) === key)
    : undefined;
}

const sameOverride = Schema.toEquivalence(Override);

const sameTimeValue = Schema.toEquivalence(TimeValue);

const unsafeExceptions =
  "This change would remove or move individual edits or cancellations. Keep the original schedule or choose This event.";

const invalidScope = "These changes don’t fit the selected scope. Check the event dates and times.";

function preservesOverrides(before: ReadonlyArray<Override>, after: ReadonlyArray<Override>) {
  if (before.length !== after.length) return false;

  const byKey = new Map(after.map((entry) => [recurrenceKey(entry.recurrenceId), entry]));

  return before.every((entry) => {
    const retained = byKey.get(recurrenceKey(entry.recurrenceId));

    return retained !== undefined && sameOverride(entry, retained);
  });
}

/** Preview the server's recurrence operation and preserve each original exception key and patch. */
export function prepareSeriesEdit(
  stored: Stored,
  selection: Occurrence,
  scope: SeriesEditScope,
  draft: EventDraft,
  timeZone: string,
  newUid: string,
  proposal?: Event,
): Result.Result<typeof EditSeries.Type, string> {
  const { event, overrides } = stored.value;
  const { recurrenceId } = selection;

  const anchor =
    scope === "this"
      ? { event: selection.event, draft: draftFromEvent(selection.event, timeZone) }
      : seriesScheduleAnchor(stored, recurrenceId, scope, timeZone);

  if (anchor === undefined)
    return Result.fail("This occurrence is no longer available for editing.");

  const built =
    proposal === undefined
      ? buildEvent(draft, event.uid, anchor.event, anchor.draft, timeZone)
      : Result.succeed(proposal);

  if (Result.isFailure(built)) return Result.fail(built.failure);

  const { title, location, description, start, end } = built.success;

  const patch: Types.Mutable<
    Pick<OccurrencePatch, "title" | "location" | "description" | "start" | "end">
  > = {};

  if (title !== anchor.event.title) patch.title = title;

  if ((location ?? "") !== (anchor.event.location ?? "")) patch.location = location ?? "";

  if ((description ?? "") !== (anchor.event.description ?? "")) {
    patch.description = description ?? "";
  }

  if (!sameTimeValue(start, anchor.event.start)) patch.start = start;

  if (end !== undefined && (proposal !== undefined || !sameTiming(draft, anchor.draft)))
    patch.end = end;

  if (
    Object.keys(patch).length === 0 &&
    (scope === "this" || draft.repeat === anchor.draft.repeat)
  ) {
    return Result.fail("Change an event detail before saving.");
  }

  if (scope === "this") {
    const key = recurrenceKey(recurrenceId);
    const other = (entry: Override) => recurrenceKey(entry.recurrenceId) !== key;
    const result = editOccurrence(event, overrides, recurrenceId, patch, { timeZone });

    if (Result.isFailure(result)) return Result.fail(invalidScope);

    return preservesOverrides(overrides.filter(other), result.success.overrides.filter(other))
      ? Result.succeed({ scope, recurrenceId, patch })
      : Result.fail(unsafeExceptions);
  }

  if (draft.repeat === null) return Result.fail("Choose how often this series repeats.");

  const seriesPatch =
    draft.repeat === anchor.draft.repeat ? patch : { ...patch, rrule: { freq: draft.repeat } };

  if (scope === "all") {
    const result = editAll(event, overrides, seriesPatch, { timeZone });

    if (Result.isFailure(result)) return Result.fail(invalidScope);

    return (draft.allDay === anchor.draft.allDay || overrides.length === 0) &&
      preservesOverrides(overrides, result.success.overrides)
      ? Result.succeed({ scope, patch: seriesPatch })
      : Result.fail(unsafeExceptions);
  }

  const result = editFollowing(event, overrides, recurrenceId, seriesPatch, { timeZone, newUid });

  if (Result.isFailure(result)) return Result.fail(invalidScope);

  const { original, following } = result.success;

  if (original !== undefined && start.value.slice(0, 10) < recurrenceId.value.slice(0, 10)) {
    return Result.fail("Start on or after the original occurrence date, or choose another scope.");
  }

  const split = instant(recurrenceId, timeZone);

  const precedesSplit = (entry: Override) =>
    Temporal.Instant.compare(instant(entry.recurrenceId, timeZone), split) < 0;

  const before = original === undefined ? [] : overrides.filter(precedesSplit);

  const after =
    original === undefined ? overrides : overrides.filter((entry) => !precedesSplit(entry));

  return (draft.allDay === anchor.draft.allDay || after.length === 0) &&
    preservesOverrides(before, original?.overrides ?? []) &&
    preservesOverrides(after, following.overrides)
    ? Result.succeed({ scope, recurrenceId, patch: seriesPatch, newUid })
    : Result.fail(unsafeExceptions);
}
