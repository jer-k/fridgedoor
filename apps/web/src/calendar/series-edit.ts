import { endAt, type Event, type TimeValue } from "@fridgedoor/calendar/model";
import type { StoredCalendar, StoredEvent } from "@fridgedoor/domain/calendar";
import { Context, Effect, Layer, Match, Schema } from "effect";
import {
  draftFromEvent,
  hasLocalEventProvenance,
  isAppEventUid,
  isEligibleForLocalEditor,
  isRepeatPresetRule,
} from "./event-draft.ts";

export const SeriesEditScope = Schema.Literals(["this", "following", "all"]);

export type SeriesEditScope = typeof SeriesEditScope.Type;

type Stored = typeof StoredEvent.Type;

export function isLocalEditCalendar(calendar: typeof StoredCalendar.Type, calendarId: string) {
  return (
    calendar.source === "local" &&
    calendar.value.id === calendarId &&
    calendar.google === undefined &&
    calendar.caldav === undefined
  );
}

export function isEditableSeries({ value: { event, overrides } }: Stored): boolean {
  return (
    isAppEventUid(event.uid) &&
    event.rrule !== undefined &&
    isRepeatPresetRule(event.rrule) &&
    isEligibleForLocalEditor(event) &&
    overrides.every(({ patch }) => patch === undefined || hasLocalEventProvenance(patch))
  );
}

export function seriesEditorZone(event: Event, calendarZone: string): string {
  return Match.valueTags(event.start, {
    ZonedDateTime: (start) => start.timeZone,
    Utc: () => "UTC",
    Date: () => calendarZone,
    Floating: () => calendarZone,
  });
}

/** Draft from the master or its unmodified split slot. */
export function seriesScheduleAnchor(
  stored: Stored,
  recurrenceId: TimeValue,
  scope: Exclude<SeriesEditScope, "this">,
  zone: string,
) {
  const { event } = stored.value;
  const rule = event.rrule;

  if (rule === undefined || !isRepeatPresetRule(rule)) return undefined;

  const anchor = { ...event };

  if (scope === "following") {
    anchor.start = recurrenceId;

    if (event.end !== undefined) anchor.end = endAt(event, recurrenceId, zone);
  }

  const draft = { ...draftFromEvent(anchor, zone), repeat: rule.freq };

  if (scope === "following" && !draft.allDay) {
    draft.startDate = recurrenceId.value.slice(0, 10);
    draft.startTime = recurrenceId.value.slice(11, 19).replace(/^(\d{2}:\d{2}):00$/u, "$1");
  }

  return { event: anchor, draft };
}

export class SeriesValidationUnavailable extends Schema.TaggedError<
  SeriesValidationUnavailable,
  { readonly brand: unique symbol }
>()("SeriesValidationUnavailable", {}) {}

export class LoadSeriesValidator extends Context.Service<
  LoadSeriesValidator,
  Effect.Effect<typeof import("./series-edit-validator.ts"), SeriesValidationUnavailable>
>()("calendar/LoadSeriesValidator") {
  static readonly layer = Layer.succeed(
    this,
    Effect.tryPromise({
      try: () => import("./series-edit-validator.ts"),
      catch: () => new SeriesValidationUnavailable(),
    }),
  );
}
