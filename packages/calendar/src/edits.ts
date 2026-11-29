import { Result, Schema, SchemaIssue } from "effect";
import {
  DateValue,
  Event,
  FloatingValue,
  InvalidRecurrenceId,
  OccurrenceLimitExceeded,
  OccurrencePatch,
  RDatePeriod,
  RecurrenceError,
  UtcValue,
  isDateValue,
  isFloatingValue,
  isPeriod,
  isZonedValue,
  rdateStart,
} from "./model.ts";
import type { Override, RDate, RRule, SeriesPatch, TimeValue } from "./model.ts";
import { applyPatch, endAt, exclusionKeys, findOriginal } from "./recurrence.ts";
import type { ExpansionError } from "./recurrence.ts";
import { ruleStarts } from "./rrule-adapter.ts";
import { compact } from "./rrule.ts";
import { compareStarts, instant, recurrenceKey, translatedStart, wall } from "./time.ts";

/** Use this time zone to interpret date and floating times while finding and shifting original slots. */
export interface EditOptions {
  readonly timeZone: string;
}

/** Split options with an optional distinct, nonempty UID for the resulting following series. */
export interface FollowingOptions extends EditOptions {
  readonly newUid?: string;
}

/** Replacement master and complete override set to persist together. */
export interface EditedSeries {
  readonly event: Event;
  readonly overrides: ReadonlyArray<Override>;
}

/** Result of splitting a series. The shortened original is absent when no slot precedes the split. */
export interface FollowingEdit {
  readonly original?: EditedSeries;
  readonly following: EditedSeries;
}

/** Invalid input or occurrence identity, or a recurrence calculation that exceeds its budget. */
export type EditError = ExpansionError | InvalidRecurrenceId;

function runEdit<A>(run: () => A): Result.Result<A, EditError> {
  try {
    return Result.succeed(run());
  } catch (error) {
    if (
      error instanceof InvalidRecurrenceId ||
      error instanceof OccurrenceLimitExceeded ||
      error instanceof RecurrenceError
    )
      return Result.fail(error);

    if (Schema.isSchemaError(error))
      return Result.fail(new RecurrenceError({ message: error.message }));

    if (error instanceof Error && SchemaIssue.isIssue(error.cause))
      return Result.fail(
        new RecurrenceError({ message: new Schema.SchemaError(error.cause).message }),
      );
    throw error;
  }
}

function requireOccurrence(event: Event, recurrenceId: TimeValue, zone: string): TimeValue {
  const original = findOriginal(event, recurrenceId, zone);

  if (original !== undefined && !exclusionKeys(event, zone).has(recurrenceKey(original)))
    return original;
  throw new InvalidRecurrenceId({ recurrenceId });
}

/** Upsert a patch at the original recurrence ID and clear any prior cancellation. An excluded or missing slot returns InvalidRecurrenceId. */
export function editOccurrence(
  event: Event,
  overrides: ReadonlyArray<Override>,
  recurrenceId: TimeValue,
  patch: OccurrencePatch,
  options: EditOptions,
): Result.Result<EditedSeries, EditError> {
  return updateOccurrence(event, overrides, recurrenceId, patch, false, options);
}

/** Mark the original recurrence ID as cancelled while retaining prior patch details. An excluded or missing slot returns InvalidRecurrenceId. */
export function cancelOccurrence(
  event: Event,
  overrides: ReadonlyArray<Override>,
  recurrenceId: TimeValue,
  options: EditOptions,
): Result.Result<EditedSeries, EditError> {
  return updateOccurrence(event, overrides, recurrenceId, {}, true, options);
}

function updateOccurrence(
  event: Event,
  overrides: ReadonlyArray<Override>,
  recurrenceId: TimeValue,
  patch: OccurrencePatch,
  cancelled: boolean,
  options: EditOptions,
): Result.Result<EditedSeries, EditError> {
  return runEdit(() => {
    const zone = options.timeZone;
    const id = requireOccurrence(event, recurrenceId, zone);
    const key = recurrenceKey(id);
    const updated: Override[] = [];
    let previous: OccurrencePatch | undefined;

    for (const entry of overrides) {
      if (
        recurrenceKey(findOriginal(event, entry.recurrenceId, zone) ?? entry.recurrenceId) === key
      )
        previous = entry.patch;
      else updated.push(entry);
    }

    const { end: _end, duration: _duration, ...details } = previous ?? {};

    const replacement =
      patch.end !== undefined || patch.duration !== undefined
        ? { ...details, ...patch }
        : { ...previous, ...patch };

    updated.push({ recurrenceId: id, cancelled, patch: OccurrencePatch.make(replacement) });

    return { event, overrides: updated };
  });
}

/** Move remaining exceptions with the series, retaining only valid original starts. */
export function editAll(
  event: Event,
  overrides: ReadonlyArray<Override>,
  patch: SeriesPatch,
  options: EditOptions,
): Result.Result<EditedSeries, EditError> {
  return runEdit(() => revise(event, overrides, event.start, patch, options.timeZone));
}

/**
 * Apply a patch from the selected original recurrence ID onward, even if that
 * occurrence has moved. The shortened original is present only if a slot
 * precedes the split. An excluded or missing slot returns InvalidRecurrenceId.
 *
 * @example
 * import { editFollowing } from "@fridgedoor/calendar";
 * import { event, utc } from "@fridgedoor/calendar/testing";
 *
 * const series = event({ rrule: { freq: "DAILY", count: 3 } });
 * const result = editFollowing(series, [], utc("2026-01-02T09:00:00Z"), {
 *   title: "New title from January 2",
 * }, { timeZone: "UTC" });
 */
export function editFollowing(
  event: Event,
  overrides: ReadonlyArray<Override>,
  recurrenceId: TimeValue,
  patch: SeriesPatch,
  options: FollowingOptions,
): Result.Result<FollowingEdit, EditError> {
  return runEdit(() => {
    const zone = options.timeZone;
    const split = requireOccurrence(event, recurrenceId, zone);
    const isBefore = (start: TimeValue) => compareStarts(start, split, zone) < 0;

    if (![event.start, ...(event.rdates ?? []).map(rdateStart)].some(isBefore)) {
      return { following: revise(event, overrides, event.start, patch, zone) };
    }

    const oldOverrides: Override[] = [];
    const newOverrides: Override[] = [];

    for (const entry of overrides) {
      (isBefore(entry.recurrenceId) ? oldOverrides : newOverrides).push(entry);
    }

    const { rrule: _rrule, rdates, exdates, ...details } = event;
    const [oldRule, newRule] = splitRule(event, split, zone);
    const oldDates = rdates?.filter((date) => isBefore(rdateStart(date)));
    const masterPrecedesSplit = isBefore(event.start);

    const oldStart = masterPrecedesSplit
      ? event.start
      : oldDates?.map(rdateStart).toSorted((a, b) => compareStarts(a, b, zone))[0];

    if (oldStart === undefined)
      throw new RecurrenceError({ message: "No occurrence precedes the split" });

    const original = Event.make({
      ...rebase(details, oldStart, zone),
      sequence: (event.sequence ?? 0) + 1,
      ...optionalRecurrence(
        masterPrecedesSplit ? oldRule : undefined,
        oldDates,
        exdates?.filter(isBefore),
      ),
    });

    const uid = options.newUid ?? `${event.uid}_R${compact(toUntil(split, zone).value)}`;

    if (uid === event.uid || uid.length === 0) {
      throw new RecurrenceError({ message: "A split requires a distinct nonempty UID" });
    }

    const { provider: _provider, ...followingDetails } = rebase({ ...details, uid }, split, zone);

    const following = {
      ...followingDetails,
      ...optionalRecurrence(
        newRule,
        rdates?.filter((date) => !isBefore(rdateStart(date))),
        exdates?.filter((start) => !isBefore(start)),
      ),
    };

    return {
      original: {
        event: original,
        overrides: oldOverrides.filter(
          ({ recurrenceId }) => findOriginal(original, recurrenceId, zone) !== undefined,
        ),
      },
      following: revise(following, newOverrides, split, patch, zone),
    };
  });
}

type RecurrenceFields = Pick<Event, "rrule" | "rdates" | "exdates">;

function optionalRecurrence(
  rule: RRule | undefined,
  dates: ReadonlyArray<RDate> | undefined,
  exclusions: ReadonlyArray<TimeValue> | undefined,
): RecurrenceFields {
  const result: { -readonly [K in keyof RecurrenceFields]: RecurrenceFields[K] } = {};

  if (rule !== undefined) result.rrule = rule;

  if (dates !== undefined) result.rdates = dates;

  if (exclusions !== undefined) result.exdates = exclusions;

  return result;
}

function rebase(event: Event, start: TimeValue, zone: string): Event {
  return event.end === undefined
    ? { ...event, start }
    : { ...event, start, end: endAt(event, start, zone) };
}

function revise(
  event: Event,
  overrides: ReadonlyArray<Override>,
  anchor: TimeValue,
  patch: SeriesPatch,
  zone: string,
): EditedSeries {
  const {
    rrule: originalRule,
    rdates: originalDates,
    exdates: originalExclusions,
    ...details
  } = event;

  const { rrule, rdates, exdates, ...fields } = patch;
  const start = fields.start ?? event.start;

  const translate = (value: TimeValue) =>
    start === anchor ? value : translatedStart(value, anchor, start, zone);

  const dates = rdates ?? originalDates?.map((date) => moveRDate(date, translate, zone));
  const revised = applyPatch(rebase(details, start, zone), fields);

  const next = {
    ...revised,
    sequence: (event.sequence ?? 0) + 1,
    ...optionalRecurrence(rrule === null ? undefined : (rrule ?? originalRule), dates, undefined),
  };

  const remap = (id: TimeValue) =>
    findOriginal(next, translate(id), zone) ?? findOriginal(next, id, zone);

  const retained = new Map<string, Override>();
  const excluded = new Map<string, TimeValue>();

  for (const id of exdates ?? originalExclusions ?? []) {
    const candidate = exdates === undefined ? remap(id) : findOriginal(next, id, zone);

    if (candidate !== undefined) excluded.set(recurrenceKey(candidate), candidate);
  }

  for (const previous of overrides) {
    const id = remap(previous.recurrenceId);

    if (id === undefined) continue;
    const key = recurrenceKey(id);

    if (!excluded.has(key)) retained.set(key, { ...previous, recurrenceId: id });
  }

  const result =
    excluded.size > 0 || exdates !== undefined || originalExclusions !== undefined
      ? { ...next, exdates: [...excluded.values()] }
      : next;

  return { event: Schema.decodeSync(Event)(result), overrides: [...retained.values()] };
}

function moveRDate(date: RDate, translate: (value: TimeValue) => TimeValue, zone: string): RDate {
  if (!isPeriod(date)) return translate(date);
  const start = translate(date.start);

  if (isDateValue(start))
    throw new RecurrenceError({ message: "A date series cannot contain RDATE periods" });

  if (date.end === undefined) return RDatePeriod.make({ ...date, start });
  const end = endAt(date, start, zone);

  if (isDateValue(end))
    throw new RecurrenceError({ message: "A recurrence period requires a timed end" });

  return RDatePeriod.make({ start, end });
}

function splitRule(
  event: Event,
  split: TimeValue,
  zone: string,
): readonly [RRule | undefined, RRule | undefined] {
  if (event.rrule === undefined) return [undefined, undefined];
  const { count, until, ...rule } = event.rrule;
  const earlier = instant(split, zone).subtract({ seconds: 1 });

  if (count !== undefined) {
    const beforeSplit = ruleStarts(event, instant(event.start, zone), earlier, zone);

    const oldLast = beforeSplit.reduce<TimeValue | undefined>(
      (last, value) => (last === undefined || compareStarts(value, last, zone) > 0 ? value : last),
      undefined,
    );

    const remaining = count - beforeSplit.length;

    return [
      oldLast === undefined ? undefined : { ...rule, until: toUntil(oldLast, zone) },
      remaining > 0 ? { ...rule, count: remaining } : undefined,
    ];
  }

  let cutoff = toUntil(split, zone);

  if (isDateValue(split)) {
    cutoff = DateValue.make({ value: wall(split).toPlainDate().subtract({ days: 1 }).toString() });
  } else if (isFloatingValue(split)) {
    cutoff = FloatingValue.make({
      value: wall(split).subtract({ seconds: 1 }).toString({ smallestUnit: "second" }),
    });
  } else {
    cutoff = UtcValue.make({ value: earlier.toString({ smallestUnit: "second" }) });
  }

  const endsBefore =
    until !== undefined &&
    (isDateValue(until)
      ? until.value < wall(split).toPlainDate().toString()
      : compareStarts(until, split, zone) < 0);

  return [{ ...rule, until: endsBefore ? until : cutoff }, endsBefore ? undefined : event.rrule];
}

function toUntil(start: TimeValue, zone: string): NonNullable<RRule["until"]> {
  return isZonedValue(start)
    ? UtcValue.make({ value: instant(start, zone).toString({ smallestUnit: "second" }) })
    : start;
}
