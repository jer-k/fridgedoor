import { Result, Schema, SchemaIssue } from "effect";
import { ByDay, DateValue, FloatingValue, RRule, RRuleError, UtcValue } from "./model.ts";

const decodeRule = Schema.decodeUnknownResult(RRule);

const numericParts: ReadonlyArray<readonly [string, keyof RRule]> = [
  ["BYMONTHDAY", "byMonthDay"],
  ["BYMONTH", "byMonth"],
  ["BYYEARDAY", "byYearDay"],
  ["BYWEEKNO", "byWeekNo"],
  ["BYHOUR", "byHour"],
  ["BYMINUTE", "byMinute"],
  ["BYSECOND", "bySecond"],
  ["BYSETPOS", "bySetPos"],
];

/** Remove ISO date and time separators for compact iCalendar values and UID suffixes. */
export function compact(value: string): string {
  return value.replace(/[-:]/g, "");
}

function parseUntil(text: string): NonNullable<RRule["until"]> {
  const date = text.replace(/^(\d{4})(\d{2})(\d{2})/, "$1-$2-$3");

  if (/^\d{8}$/.test(text)) return DateValue.make({ value: date });

  if (!/^\d{8}T\d{6}Z?$/.test(text)) throw new RRuleError({ message: "Invalid UNTIL value" });
  const local = date.replace(/T(\d{2})(\d{2})(\d{2})/, "T$1:$2:$3");

  return local.endsWith("Z")
    ? UtcValue.make({ value: local })
    : FloatingValue.make({ value: local });
}

function integer(value: string): number {
  if (!/^[+-]?\d+$/.test(value)) throw new RRuleError({ message: `Invalid integer: ${value}` });

  return Number(value);
}

function parseDay(value: string): typeof ByDay.Type {
  const match = /^([+-]?\d+)?(MO|TU|WE|TH|FR|SA|SU)$/.exec(value);

  if (!match) throw new RRuleError({ message: `Invalid BYDAY value: ${value}` });

  const fields =
    match[1] === undefined ? { day: match[2] } : { day: match[2], ordinal: integer(match[1]) };

  return Schema.decodeUnknownSync(ByDay)(fields);
}

/** Parse an RFC 5545 rule value. An optional RRULE: prefix is accepted. */
export function parseRRule(text: string): Result.Result<RRule, RRuleError> {
  const fields: Record<
    string,
    string | number | RRule["until"] | RRule["byDay"] | ReadonlyArray<number>
  > = {};

  const seen = new Set<string>();

  const input = text
    .trim()
    .toUpperCase()
    .replace(/^RRULE:/, "");

  try {
    for (const part of input.split(";")) {
      const [key, value, ...rest] = part.split("=");

      if (!key || !value || rest.length > 0 || seen.has(key)) {
        throw new RRuleError({ message: `Invalid or repeated rule part: ${part}` });
      }

      seen.add(key);

      switch (key) {
        case "FREQ":
        case "WKST":
          fields[key.toLowerCase()] = value;
          break;
        case "INTERVAL":
        case "COUNT":
          fields[key.toLowerCase()] = integer(value);
          break;
        case "UNTIL":
          fields.until = parseUntil(value);
          break;
        case "BYDAY":
          fields.byDay = value.split(",").map(parseDay);
          break;
        default: {
          const numeric = numericParts.find(([name]) => name === key);

          if (!numeric) throw new RRuleError({ message: `Unsupported rule part: ${key}` });
          fields[numeric[1]] = value.split(",").map(integer);
        }
      }
    }

    return Result.mapError(
      decodeRule(fields),
      (error) => new RRuleError({ message: error.message }),
    );
  } catch (error) {
    if (error instanceof RRuleError) return Result.fail(error);

    if (Schema.isSchemaError(error)) return Result.fail(new RRuleError({ message: error.message }));

    if (error instanceof Error && SchemaIssue.isIssue(error.cause))
      return Result.fail(new RRuleError({ message: new Schema.SchemaError(error.cause).message }));
    throw error;
  }
}

/** Format a validated rule as an RFC 5545 value without the RRULE: prefix. */
export function formatRRule(rule: RRule): string {
  const parts = [`FREQ=${rule.freq}`];

  if (rule.interval !== undefined) parts.push(`INTERVAL=${rule.interval}`);

  if (rule.count !== undefined) parts.push(`COUNT=${rule.count}`);

  if (rule.until !== undefined) parts.push(`UNTIL=${compact(rule.until.value)}`);

  if (rule.wkst !== undefined) parts.push(`WKST=${rule.wkst}`);

  if (rule.byDay !== undefined) {
    parts.push(`BYDAY=${rule.byDay.map(({ ordinal, day }) => `${ordinal ?? ""}${day}`).join(",")}`);
  }

  for (const [name, key] of numericParts) {
    const values = rule[key];

    if (Array.isArray(values)) parts.push(`${name}=${values.join(",")}`);
  }

  return parts.join(";");
}
