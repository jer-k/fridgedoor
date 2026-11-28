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

export const DateString = Schema.String.check(
  Schema.isPattern(datePattern),
  Schema.makeFilter(validDate, { expected: "a Gregorian date" }),
);

export const LocalDateTime = Schema.String.check(
  Schema.isPattern(localPattern),
  Schema.makeFilter(validDate, { expected: "a Gregorian local date-time" }),
);

export const UtcDateTime = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\dZ$/),
  Schema.makeFilter(validDate, { expected: "a Gregorian UTC date-time" }),
);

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

export const DateValue = Schema.TaggedStruct("Date", { value: DateString });

export const ZonedValue = Schema.TaggedStruct("ZonedDateTime", {
  value: LocalDateTime,
  timeZone: TimeZone,
});

export const UtcValue = Schema.TaggedStruct("Utc", { value: UtcDateTime });

export const FloatingValue = Schema.TaggedStruct("Floating", { value: LocalDateTime });

const TimedValue = Schema.Union([ZonedValue, UtcValue, FloatingValue]);

export const TimeValue = Schema.Union([DateValue, ZonedValue, UtcValue, FloatingValue]);

export type TimeValue = typeof TimeValue.Type;

export const isDateValue = Predicate.isTagged("Date");

export const isFloatingValue = Predicate.isTagged("Floating");

export const isUtcValue = Predicate.isTagged("Utc");

export const isZonedValue = Predicate.isTagged("ZonedDateTime");

export const Duration = Schema.String.check(
  Schema.isPattern(
    /^\+?P(?:\d+W|\d+D(?:T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)?|T(?=\d)(?:\d+H)?(?:\d+M)?(?:\d+S)?)$/,
  ),
);

export const RDatePeriod = Schema.TaggedStruct("Period", {
  start: TimedValue,
  end: Schema.optionalKey(TimedValue),
  duration: Schema.optionalKey(Duration),
}).check(
  Schema.makeFilter((period) => (period.end === undefined) !== (period.duration === undefined), {
    expected: "one of end and duration",
  }),
);

export type RDatePeriod = typeof RDatePeriod.Type;

export const RDate = Schema.Union([TimeValue, RDatePeriod]);

export type RDate = typeof RDate.Type;

export const isPeriod = Predicate.isTagged("Period");

export function rdateStart(date: RDate): TimeValue {
  return isPeriod(date) ? date.start : date;
}

export const Frequency = Schema.Literals([
  "YEARLY",
  "MONTHLY",
  "WEEKLY",
  "DAILY",
  "HOURLY",
  "MINUTELY",
  "SECONDLY",
]);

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

export const ByDay = Schema.Struct({
  day: Weekday,
  ordinal: Schema.optionalKey(signed(53)),
});

export const Until = Schema.Union([DateValue, UtcValue, FloatingValue]);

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

export type RRule = typeof RRule.Type;

export const Parameters = Schema.Record(
  Schema.String,
  Schema.Union([Schema.String, Schema.Array(Schema.String)]),
);

export const ExtraProperty = Schema.TupleWithRest(
  Schema.Tuple([Schema.String, Parameters, Schema.String]),
  [Schema.Json],
);

export const Extra = Schema.Struct({
  properties: Schema.optionalKey(Schema.Array(ExtraProperty)),
  // Canonical ICS component text, including BEGIN and END.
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

export type Extra = typeof Extra.Type;

export const Provider = Schema.Struct({
  source: Schema.optionalKey(Schema.String),
  externalId: Schema.optionalKey(Schema.String),
  etag: Schema.optionalKey(Schema.String),
});

export const Status = Schema.Literals(["confirmed", "tentative", "cancelled"]);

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

export type Event = typeof Event.Type;

const patchFields = {
  title: Schema.optionalKey(Schema.String),
  start: Schema.optionalKey(TimeValue),
  ...optionalDetails,
};

export const OccurrencePatch = Schema.Struct(patchFields).check(exclusiveEnd);

export type OccurrencePatch = typeof OccurrencePatch.Type;

export const SeriesPatch = Schema.Struct({
  ...patchFields,
  ...recurrenceFields,
  rrule: Schema.optionalKey(Schema.NullOr(RRule)),
}).check(exclusiveEnd);

export type SeriesPatch = typeof SeriesPatch.Type;

export const Override = Schema.Struct({
  recurrenceId: TimeValue,
  cancelled: Schema.Boolean,
  patch: Schema.optionalKey(OccurrencePatch),
});

export type Override = typeof Override.Type;

export const Occurrence = Schema.Struct({
  id: Schema.String,
  uid: Schema.String,
  recurrenceId: TimeValue,
  start: TimeValue,
  end: TimeValue,
  overridden: Schema.Boolean,
  event: Event,
});

export type Occurrence = typeof Occurrence.Type;

export const Calendar = Schema.Struct({
  id: Schema.String.check(Schema.isNonEmpty()),
  name: Schema.String,
  colour: Schema.String,
  timeZone: TimeZone,
  extra: Schema.optionalKey(Extra),
});

export type Calendar = typeof Calendar.Type;

export class RecurrenceError extends Schema.TaggedError<
  RecurrenceError,
  { readonly brand: unique symbol }
>()("RecurrenceError", { message: Schema.String }) {}

export class OccurrenceLimitExceeded extends Schema.TaggedError<
  OccurrenceLimitExceeded,
  { readonly brand: unique symbol }
>()("OccurrenceLimitExceeded", { limit: positive }) {}

export class InvalidRecurrenceId extends Schema.TaggedError<
  InvalidRecurrenceId,
  { readonly brand: unique symbol }
>()("InvalidRecurrenceId", { recurrenceId: TimeValue }) {}

export class RRuleError extends Schema.TaggedError<RRuleError, { readonly brand: unique symbol }>()(
  "RRuleError",
  { message: Schema.String },
) {}
