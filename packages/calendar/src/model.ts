import { Predicate, Schema } from "effect";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const localPattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$/;

function validDate(value: string): boolean {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthLengths = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  return day > 0 && day <= (monthLengths[month - 1] ?? 0);
}

/** Gregorian calendar date in YYYY-MM-DD form without a time or zone. */
export const DateString = Schema.String.check(
  Schema.isPattern(datePattern),
  Schema.makeFilter(validDate, { expected: "a Gregorian date" }),
);

/** Gregorian wall time through whole seconds, without a UTC offset or zone. */
export const LocalDateTime = Schema.String.check(
  Schema.isPattern(localPattern),
  Schema.makeFilter(validDate, { expected: "a Gregorian local date-time" }),
);

/** Gregorian timestamp through whole seconds, ending in Z. */
export const UtcDateTime = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\dZ$/),
  Schema.makeFilter(validDate, { expected: "a Gregorian UTC date-time" }),
);

/** Named IANA time zone recognized by the runtime, including UTC. */
export const TimeZone = Schema.String.check(
  Schema.makeFilter(
    (value) => {
      if (!/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/.test(value)) return false;

      try {
        new Intl.DateTimeFormat("en", { timeZone: value });

        return true;
      } catch (error) {
        if (error instanceof RangeError) return false;
        throw error;
      }
    },
    { expected: "an IANA time zone" },
  ),
);

/** Tagged all-day date interpreted at the start of the day in the caller’s read zone. */
export const DateValue = Schema.TaggedStruct("Date", { value: DateString });

/** Tagged wall time tied to an IANA zone so recurring events follow local clock changes. */
export const ZonedValue = Schema.TaggedStruct("ZonedDateTime", {
  value: LocalDateTime,
  timeZone: TimeZone,
});

/** Tagged absolute instant stored as a second-precision UTC timestamp. */
export const UtcValue = Schema.TaggedStruct("Utc", { value: UtcDateTime });

/** Tagged wall time interpreted in the caller’s read zone on each expansion. */
export const FloatingValue = Schema.TaggedStruct("Floating", { value: LocalDateTime });

const TimedValue = Schema.Union([ZonedValue, UtcValue, FloatingValue]);

/** Wire schema for dates and UTC, zoned or floating second-precision times. */
export const TimeValue = Schema.Union([DateValue, ZonedValue, UtcValue, FloatingValue]);

/** Decoded calendar time. Date and floating variants need an external zone to resolve to an instant. */
export type TimeValue = typeof TimeValue.Type;

/** Narrow a tagged time to its all-day date variant. */
export const isDateValue = Predicate.isTagged("Date");

/** Narrow a tagged time to its read-zone-relative wall time variant. */
export const isFloatingValue = Predicate.isTagged("Floating");

/** Narrow a tagged time to its absolute UTC variant. */
export const isUtcValue = Predicate.isTagged("Utc");

/** Narrow a tagged time to its named-zone wall time variant. */
export const isZonedValue = Predicate.isTagged("ZonedDateTime");

/** Nonnegative RFC 5545 duration in weeks or days, hours, minutes and seconds. Days and weeks are nominal and can span offset transitions. */
export const Duration = Schema.String.check(
  Schema.isPattern(
    /^\+?P(?:\d+W|\d+D(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)?|T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)$/,
  ),
);

/** Additional timed start with exactly one explicit end or duration. */
export const RDatePeriod = Schema.TaggedStruct("Period", {
  start: TimedValue,
  end: Schema.optionalKey(TimedValue),
  duration: Schema.optionalKey(Duration),
}).check(
  Schema.makeFilter((period) => (period.end === undefined) !== (period.duration === undefined), {
    expected: "one of end and duration",
  }),
);

/** Decoded recurrence period whose end or duration applies only to this occurrence. */
export type RDatePeriod = typeof RDatePeriod.Type;

/** Additional recurrence date or time, optionally with its own duration or end. */
export const RDate = Schema.Union([TimeValue, RDatePeriod]);

/** Decoded additional start. A bare time inherits the master duration. */
export type RDate = typeof RDate.Type;

/** Check whether an additional date has its own end or duration. */
export const isPeriod = Predicate.isTagged("Period");

/** Get the original start of an additional date, including one expressed as a period. */
export function rdateStart(date: RDate): TimeValue {
  return isPeriod(date) ? date.start : date;
}

/** RFC 5545 recurrence interval units from years through seconds. */
export const Frequency = Schema.Literals([
  "YEARLY",
  "MONTHLY",
  "WEEKLY",
  "DAILY",
  "HOURLY",
  "MINUTELY",
  "SECONDLY",
]);

/** Two-letter RFC 5545 weekday codes for recurrence selectors and week starts. */
export const Weekday = Schema.Literals(["MO", "TU", "WE", "TH", "FR", "SA", "SU"]);

const positive = Schema.Int.check(
  Schema.isGreaterThan(0),
  Schema.isLessThanOrEqualTo(2_147_483_647),
);

const unsigned = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(0),
  Schema.isLessThanOrEqualTo(2_147_483_647),
);

const integerBetween = (minimum: number, maximum: number) =>
  Schema.Int.check(Schema.isBetween({ minimum, maximum }));

const signed = (maximum: number) =>
  integerBetween(-maximum, maximum).check(
    Schema.makeFilter((value) => value !== 0, { expected: "a nonzero integer" }),
  );

const list = <S extends Schema.Constraint>(schema: S) =>
  Schema.optionalKey(Schema.Array(schema).check(Schema.isNonEmpty()));

/** Weekday selector with an optional nonzero ordinal. Negative ordinals count from the end of the recurrence period. */
export const ByDay = Schema.Struct({
  day: Weekday,
  ordinal: Schema.optionalKey(signed(53)),
});

/** Inclusive recurrence cutoff represented as a date, floating wall time or absolute UTC instant. */
export const Until = Schema.Union([DateValue, UtcValue, FloatingValue]);

/** RFC 5545 recurrence selectors. COUNT and UNTIL are exclusive, and BY-parts must be valid for the frequency and related selectors. */
export const RRule = Schema.Struct({
  freq: Frequency,
  interval: Schema.optionalKey(positive),
  count: Schema.optionalKey(positive),
  until: Schema.optionalKey(Until),
  wkst: Schema.optionalKey(Weekday),
  byDay: list(ByDay),
  byMonthDay: list(signed(31)),
  byMonth: list(integerBetween(1, 12)),
  byYearDay: list(signed(366)),
  byWeekNo: list(signed(53)),
  byHour: list(integerBetween(0, 23)),
  byMinute: list(integerBetween(0, 59)),
  bySecond: list(integerBetween(0, 59)),
  bySetPos: list(signed(366)),
}).check(
  Schema.makeFilter((rule) => rule.count === undefined || rule.until === undefined, {
    expected: "at most one of COUNT and UNTIL",
  }),
  Schema.makeFilter(
    (rule) =>
      (rule.byWeekNo === undefined || rule.freq === "YEARLY") &&
      (rule.byMonthDay === undefined || rule.freq !== "WEEKLY") &&
      (rule.byYearDay === undefined || !["DAILY", "WEEKLY", "MONTHLY"].includes(rule.freq)) &&
      (!rule.byDay?.some((entry) => entry.ordinal !== undefined) ||
        rule.freq === "MONTHLY" ||
        (rule.freq === "YEARLY" && rule.byWeekNo === undefined)) &&
      (rule.bySetPos === undefined ||
        [
          rule.byDay,
          rule.byMonthDay,
          rule.byMonth,
          rule.byYearDay,
          rule.byWeekNo,
          rule.byHour,
          rule.byMinute,
          rule.bySecond,
        ].some((part) => part !== undefined)),
    { expected: "BY-parts allowed for the frequency and other rule parts" },
  ),
);

/** Decoded recurrence rule. A missing interval means one frequency unit. */
export type RRule = typeof RRule.Type;

/** ICS parameter names and their single or repeated string values. */
export const Parameters = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Array(Schema.String)]),
);

/** Unmodelled ICS property as name, parameters, value type and zero or more JSON values. */
export const ExtraProperty = Schema.TupleWithRest(
  Schema.Tuple([Schema.String, Parameters, Schema.String]),
  [Schema.Json],
);

/** Preserved ICS data. Property parameter records are indexed by the occurrence of that property name. */
export const Extra = Schema.Struct({
  properties: Schema.optionalKey(Schema.Array(ExtraProperty)),
  /** Canonical ICS component text including BEGIN and END. */
  components: Schema.optionalKey(Schema.Array(Schema.String)),
  parameters: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String,
        index: unsigned,
        values: Parameters,
      }),
    ),
  ),
});

/** Decoded passthrough data for ICS round trips, including whole components and unmodelled parameters. */
export type Extra = typeof Extra.Type;

/** Optional originating provider, external event ID and opaque provider ETag. */
export const Provider = Schema.Struct({
  source: Schema.optionalKey(Schema.String),
  externalId: Schema.optionalKey(Schema.String),
  etag: Schema.optionalKey(Schema.String),
});

/** Event participation state. Cancelled events and overrides are omitted from expansion. */
export const Status = Schema.Literals(["confirmed", "tentative", "cancelled"]);

/** Whether the event blocks free/busy time. Transparent events leave time free. */
export const Transparency = Schema.Literals(["opaque", "transparent"]);

const optionalDetails = {
  description: Schema.optionalKey(Schema.String),
  location: Schema.optionalKey(Schema.String),
  end: Schema.optionalKey(TimeValue),
  duration: Schema.optionalKey(Duration),
  status: Schema.optionalKey(Status),
  transparency: Schema.optionalKey(Transparency),
  sequence: Schema.optionalKey(unsigned),
  created: Schema.optionalKey(UtcDateTime),
  lastModified: Schema.optionalKey(UtcDateTime),
  dtstamp: Schema.optionalKey(UtcDateTime),
  categories: Schema.optionalKey(Schema.Array(Schema.String)),
  extra: Schema.optionalKey(Extra),
  provider: Schema.optionalKey(Provider),
};

const recurrenceFields = {
  rrule: Schema.optionalKey(RRule),
  rdates: Schema.optionalKey(Schema.Array(RDate)),
  exdates: Schema.optionalKey(Schema.Array(TimeValue)),
};

const exclusiveEnd = Schema.makeFilter(
  (fields: { readonly end?: TimeValue; readonly duration?: string }) =>
    fields.end === undefined || fields.duration === undefined,
  { expected: "at most one of end and duration" },
);

/** Master event keyed by calendar ID and UID. Specify either an end or a duration. Date starts require date ends or whole-day durations. */
export const Event = Schema.Struct({
  uid: Schema.String.check(Schema.isNonEmpty()),
  calendarId: Schema.String.check(Schema.isNonEmpty()),
  title: Schema.String,
  start: TimeValue,
  ...optionalDetails,
  ...recurrenceFields,
}).check(
  exclusiveEnd,
  Schema.makeFilter(
    (event) =>
      (event.end === undefined || isDateValue(event.end) === isDateValue(event.start)) &&
      (!isDateValue(event.start) || !event.duration?.includes("T")),
    {
      expected:
        "a date end or whole-day duration for a date start, and a timed end for a timed start",
    },
  ),
);

/** Decoded master event. Its rule, additional dates and exclusions are relative to its original start. */
export type Event = typeof Event.Type;

const patchFields = {
  title: Schema.optionalKey(Schema.String),
  start: Schema.optionalKey(TimeValue),
  ...optionalDetails,
};

/** Optional overrides to one occurrence’s times or event details. End and duration are mutually exclusive. */
export const OccurrencePatch = Schema.Struct(patchFields).check(exclusiveEnd);

/** Decoded single-occurrence changes. Omitted fields inherit their original values. */
export type OccurrencePatch = typeof OccurrencePatch.Type;

/** Changes to the master and its recurrence fields. An explicit null RRULE clears the rule. */
export const SeriesPatch = Schema.Struct({
  ...patchFields,
  ...recurrenceFields,
  rrule: Schema.optionalKey(Schema.NullOr(RRule)),
}).check(exclusiveEnd);

/** Decoded series changes used by whole-series and following edits. */
export type SeriesPatch = typeof SeriesPatch.Type;

/** Replacement or cancellation keyed by the original recurrence time, even if the replacement moves the start. */
export const Override = Schema.Struct({
  recurrenceId: TimeValue,
  cancelled: Schema.Boolean,
  patch: Schema.optionalKey(OccurrencePatch),
});

/** Decoded occurrence exception. A cancellation suppresses the original slot. */
export type Override = typeof Override.Type;

const occurrenceFields = {
  id: Schema.String,
  uid: Schema.String,
  recurrenceId: TimeValue,
  overridden: Schema.Boolean,
  event: Event,
};

/** Expanded timed occurrence with the resolved UTC instants of its actual start and end. */
export const TimedOccurrence = Schema.Struct({
  ...occurrenceFields,
  start: TimedValue,
  end: TimedValue,
  startInstant: UtcDateTime,
  endInstant: UtcDateTime,
});

/** Expanded all-day or timed occurrence. */
export const Occurrence = Schema.Union([
  Schema.Struct({ ...occurrenceFields, start: DateValue, end: DateValue }),
  TimedOccurrence,
]);

/** Decoded occurrence whose ID combines the master UID and canonical original recurrence key. */
export type Occurrence = typeof Occurrence.Type;

/** Calendar metadata with a nonempty ID, display name and colour, named zone and optional ICS passthrough data. */
export const Calendar = Schema.Struct({
  id: Schema.String.check(Schema.isNonEmpty()),
  name: Schema.String,
  colour: Schema.String,
  timeZone: TimeZone,
  extra: Schema.optionalKey(Extra),
});

/** Decoded calendar metadata shared by the SQL store and ICS codec. */
export type Calendar = typeof Calendar.Type;

/** An invalid recurrence operation or time calculation, with a diagnostic message. */
export class RecurrenceError extends Schema.TaggedError<
  RecurrenceError,
  { readonly brand: unique symbol }
>()("RecurrenceError", { message: Schema.String }) {}

/** Expansion could not finish within the reported occurrence count or recurrence traversal budget. */
export class OccurrenceLimitExceeded extends Schema.TaggedError<
  OccurrenceLimitExceeded,
  { readonly brand: unique symbol }
>()("OccurrenceLimitExceeded", { limit: positive }) {}

/** The requested original start does not identify an editable slot in the series. */
export class InvalidRecurrenceId extends Schema.TaggedError<
  InvalidRecurrenceId,
  { readonly brand: unique symbol }
>()("InvalidRecurrenceId", { recurrenceId: TimeValue }) {}

/** An RFC 5545 recurrence rule failed parsing or schema validation. */
export class RRuleError extends Schema.TaggedError<RRuleError, { readonly brand: unique symbol }>()(
  "RRuleError",
  { message: Schema.String },
) {}
