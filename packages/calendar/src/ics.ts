import { Predicate, Result, Schema, SchemaIssue } from "effect";
import ICAL from "ical.js";
import { ianaZone, zoneBlock } from "./ics-time-zones.ts";
import {
  Calendar,
  DateValue,
  Event,
  ExtraProperty,
  FloatingValue,
  OccurrencePatch,
  Override,
  Parameters,
  RDatePeriod,
  RRuleError,
  UtcValue,
  ZonedValue,
  isDateValue,
  isPeriod,
  isZonedValue,
} from "./model.ts";
import type { Extra, RDate, RRule, TimeValue } from "./model.ts";
import { formatRRule, parseRRule } from "./rrule.ts";

/**
 * An invalid ICS document or unrepresentable model value. The optional
 * `feedReference` reason identifies event data that contains a subscription address.
 */
export class IcsError extends Schema.TaggedError<IcsError, { readonly brand: unique symbol }>()(
  "IcsError",
  { message: Schema.String, reason: Schema.optionalKey(Schema.Literal("feedReference")) },
) {}

/** Detached VEVENT associated with its calendar and master UID. */
export const IcsOverride = Schema.Struct({
  calendarId: Schema.String,
  uid: Schema.String,
  override: Override,
});

/** Decoded ICS override keyed by calendar, series UID and original recurrence ID. */
export type IcsOverride = typeof IcsOverride.Type;

/** Calendar collection with event masters and detached occurrence overrides. */
export const IcsDocument = Schema.Struct({
  calendars: Schema.Array(Calendar),
  events: Schema.Array(Event),
  overrides: Schema.Array(IcsOverride),
});

/** Decoded calendar interchange payload. Events and overrides refer to calendars by ID. */
export type IcsDocument = typeof IcsDocument.Type;

type Property = typeof ExtraProperty.Type;

type Component = readonly [string, ReadonlyArray<Property>, ReadonlyArray<Component>];

type Writable<T> = { -readonly [K in keyof T]: T[K] };

const componentSchema: Schema.Codec<Component> = Schema.suspend(() =>
  Schema.Tuple([Schema.String, Schema.Array(ExtraProperty), Schema.Array(componentSchema)]),
);

const decodeComponent = Schema.decodeUnknownSync(componentSchema);

const decodeComponents = Schema.decodeUnknownSync(
  Schema.Union([componentSchema, Schema.Array(componentSchema)]),
);

/** Recognize malformed recurrence values because ical.js reports these parser failures as plain Errors. */
const icalValueError =
  /^(?:Could not extract integer from "|invalid (?:frequency|WKST value|BYDAY value) "|BY[A-Z]+: invalid value ")/;

const generatedMarker = "x-calendar-core-generated";

const fileDefaults: readonly Property[] = [
  ["prodid", {}, "text", "-//Calendar Core//Calendar 1.0//EN"],
  ["version", {}, "text", "2.0"],
];

const defaultStamp = "1970-01-01T00:00:00Z";

function propertyValue(property: Property | undefined): string | undefined {
  const value = property?.[3];

  if (value === undefined) return undefined;

  if (!Predicate.isString(value))
    throw new IcsError({ message: `Expected text for ${property?.[0]}` });

  return value;
}

/** Decode escaped text in calendar-level X-properties when older producers omit VALUE=TEXT. */
function calendarText(property: Property | undefined): string | undefined {
  const value = propertyValue(property);

  if (property?.[2] !== "unknown") return value;

  return value?.replace(/\\([nN,;\\])/g, (match, escaped: string) =>
    escaped === "n" || escaped === "N" ? "\n" : escaped || match,
  );
}

function propertyText(props: ReadonlyArray<Property>, name: string): string | undefined {
  return propertyValue(props.find(([key]) => name === key));
}

function parameter(values: typeof Parameters.Type, name: string): string | undefined {
  const value = values[name];

  return Predicate.isString(value) ? value : value?.[0];
}

function compactComponent(component: Component): string {
  const lines: string[] = [];
  writeComponent(component, lines);

  return lines.join("\r\n");
}

type OmitExtraValue = (value: string) => boolean;

function containsOmittedValue(value: Schema.Json, omit: OmitExtraValue): boolean {
  if (Predicate.isString(value)) return omit(value);

  if (value === null || Predicate.isNumber(value) || Predicate.isBoolean(value)) return false;

  return Object.values(value).some((entry) => containsOmittedValue(entry, omit));
}

function cleanParameters(values: typeof Parameters.Type, omit: OmitExtraValue) {
  return Object.fromEntries(
    Object.entries(values).filter(([, value]) => !containsOmittedValue(value, omit)),
  );
}

function cleanProperties(properties: ReadonlyArray<Property>, omit: OmitExtraValue): Property[] {
  return properties.flatMap(([name, params, type, ...values]) =>
    values.some((value) => containsOmittedValue(value, omit))
      ? []
      : [[name, cleanParameters(params, omit), type, ...values]],
  );
}

function cleanComponent([name, properties, children]: Component, omit: OmitExtraValue): Component {
  return [
    name,
    cleanProperties(properties, omit),
    children.map((child) => cleanComponent(child, omit)),
  ];
}

class Reader {
  private readonly used = new Set<Property>();
  private readonly parameters: NonNullable<Extra["parameters"]>[number][] = [];

  readonly component: Component;

  private readonly omitExtraValue: OmitExtraValue | undefined;

  constructor(component: Component, omitExtraValue?: OmitExtraValue) {
    this.component = component;
    this.omitExtraValue = omitExtraValue;
  }

  private take(property: Property, index: number) {
    this.used.add(property);
    const [name, { tzid: _tzid, ...params }] = property;

    const values =
      this.omitExtraValue === undefined ? params : cleanParameters(params, this.omitExtraValue);

    if (Object.keys(values).length > 0) this.parameters.push({ name, index, values });
  }

  one(name: string): Property | undefined {
    const values = this.component[1].filter(([key]) => key === name);

    if (values.length > 1) throw new IcsError({ message: `Unexpected repeated ${name}` });
    const property = values[0];

    if (property !== undefined) this.take(property, 0);

    return property;
  }

  list(name: string): Property[] | undefined {
    const values: Property[] = [];
    let found = false;

    for (const property of this.component[1]) {
      if (property[0] !== name) continue;
      found = true;

      for (const value of property.slice(3)) {
        this.take(property, values.length);
        values.push([property[0], property[1], property[2], value]);
      }

      if (property.length === 3) this.used.add(property);
    }

    return found ? values : undefined;
  }

  extra(includeChild: (child: Component) => boolean = () => true): Extra | undefined {
    const unused = this.component[1].filter((property) => !this.used.has(property));
    const omit = this.omitExtraValue;
    const properties = omit === undefined ? unused : cleanProperties(unused, omit);

    const components = this.component[2]
      .filter(includeChild)
      .map((child) => compactComponent(omit === undefined ? child : cleanComponent(child, omit)));

    this.parameters.sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : a.index - b.index,
    );
    const extra: Writable<Extra> = {};

    if (properties.length > 0) extra.properties = properties;

    if (components.length > 0) extra.components = components;

    if (this.parameters.length > 0) extra.parameters = this.parameters;

    return Object.keys(extra).length > 0 ? extra : undefined;
  }
}

/** Project explicit values in custom VTIMEZONEs to UTC because the model requires an IANA identifier for a zoned time. Interpret an unresolved TZID in UTC. */
function readTime(property: Property, zones: ReadonlyMap<string, ICAL.Timezone>): TimeValue {
  const value = propertyValue(property);

  if (value === undefined) throw new IcsError({ message: `Missing value for ${property[0]}` });

  if (property[2] === "date") return DateValue.make({ value });

  if (property[2] !== "date-time")
    throw new IcsError({ message: `Unexpected time type: ${property[2]}` });

  if (value.endsWith("Z")) return UtcValue.make({ value });
  const tzid = parameter(property[1], "tzid");

  if (tzid === undefined) return FloatingValue.make({ value });
  const definition = zones.get(tzid);
  const location = definition?.component?.getFirstPropertyValue("x-lic-location");
  const mapped = ianaZone(tzid) ?? (Predicate.isString(location) ? ianaZone(location) : undefined);

  if (mapped !== undefined) return ZonedValue.make({ value, timeZone: mapped });

  const { value: validated } = FloatingValue.make({ value });

  if (definition === undefined) return UtcValue.make({ value: `${validated}Z` });
  const local = ICAL.Time.fromDateTimeString(validated);
  local.adjust(0, 0, 0, -definition.utcOffset(local));

  return UtcValue.make({ value: `${local.toString()}Z` });
}

function readRDate(property: Property, zones: ReadonlyMap<string, ICAL.Timezone>): RDate {
  if (property[2] !== "period") return readTime(property, zones);
  const [, params, , value] = property;

  const [first, last] = Schema.decodeUnknownSync(Schema.Tuple([Schema.String, Schema.String]))(
    value,
  );

  const start = readTime(["rdate", params, "date-time", first], zones);

  if (isDateValue(start))
    throw new IcsError({ message: "A recurrence period requires a timed start" });

  if (/^[+-]?P/.test(last)) return RDatePeriod.make({ start, duration: last });
  const end = readTime(["rdate", params, "date-time", last], zones);

  if (isDateValue(end)) throw new IcsError({ message: "A recurrence period requires a timed end" });

  return RDatePeriod.make({ start, end });
}

const textFields = [
  ["summary", "title"],
  ["description", "description"],
  ["location", "location"],
  ["duration", "duration"],
  ["created", "created"],
  ["last-modified", "lastModified"],
  ["dtstamp", "dtstamp"],
] as const;

function readDetails(
  reader: Reader,
  zones: ReadonlyMap<string, ICAL.Timezone>,
): Writable<OccurrencePatch> {
  const fields: Writable<OccurrencePatch> = {};

  for (const [name, key] of textFields) {
    const value = propertyValue(reader.one(name));

    if (value !== undefined) fields[key] = value;
  }

  const start = reader.one("dtstart");
  const end = reader.one("dtend");

  if (start !== undefined) fields.start = readTime(start, zones);

  if (end !== undefined) fields.end = readTime(end, zones);
  const status = propertyValue(reader.one("status"));
  const transparency = propertyValue(reader.one("transp"));

  if (status !== undefined)
    fields.status = Schema.decodeUnknownSync(Event.fields.status)(status.toLowerCase());

  if (transparency !== undefined)
    fields.transparency = Schema.decodeUnknownSync(Event.fields.transparency)(
      transparency.toLowerCase(),
    );
  const sequence = reader.one("sequence")?.[3];

  if (sequence !== undefined)
    fields.sequence = Schema.decodeUnknownSync(Event.fields.sequence)(sequence);
  const categories = reader.list("categories");

  if (categories !== undefined)
    fields.categories = categories.map((item) => propertyValue(item) ?? "");

  return fields;
}

function readRule(reader: Reader): RRule | undefined {
  const property = reader.one("rrule");

  if (property === undefined) return undefined;
  const [name, , type, ...values] = property;
  const line = ICAL.stringify.property([name, {}, type, ...values], ICAL.design.icalendar, true);

  return Result.getOrThrow(parseRRule(line.slice("RRULE:".length)));
}

/** Retain RECURRENCE-ID on standalone detached events so a later import can recognize them. Use it as DTSTART when the export omits DTSTART. */
function readEvent(
  component: Component,
  calendarId: string,
  zones: ReadonlyMap<string, ICAL.Timezone>,
  isMaster: boolean,
  omitExtraValue: OmitExtraValue | undefined,
): Event | IcsOverride {
  const reader = new Reader(component, omitExtraValue);
  const uid = propertyValue(reader.one("uid"));

  if (uid === undefined || uid.length === 0)
    throw new IcsError({ message: "VEVENT requires a UID" });
  const details = readDetails(reader, zones);
  details.dtstamp ??= defaultStamp;

  if (!isMaster) {
    const recurrenceId = reader.one("recurrence-id");

    if (recurrenceId === undefined)
      throw new IcsError({ message: "Override requires a RECURRENCE-ID" });
    const extra = reader.extra();

    if (extra !== undefined) details.extra = extra;
    const cancelled = details.status === "cancelled";

    if (cancelled) delete details.status;

    return {
      calendarId,
      uid,
      override: Override.make({
        recurrenceId: readTime(recurrenceId, zones),
        cancelled,
        patch: OccurrencePatch.make(details),
      }),
    };
  }

  const orphanId = component[1].find(([name]) => name === "recurrence-id");
  const start = details.start ?? (orphanId === undefined ? undefined : readTime(orphanId, zones));

  if (start === undefined) throw new IcsError({ message: `VEVENT ${uid} requires a DTSTART` });
  const rrule = readRule(reader);
  const rdates = reader.list("rdate")?.map((item) => readRDate(item, zones));
  const exdates = reader.list("exdate")?.map((item) => readTime(item, zones));
  const extra = reader.extra();

  if (extra !== undefined) details.extra = extra;

  const event: Writable<Event> = { ...details, uid, calendarId, title: details.title ?? "", start };

  if (rrule !== undefined) event.rrule = rrule;

  if (rdates !== undefined) event.rdates = rdates;

  if (exdates !== undefined) event.exdates = exdates;

  return Event.make(event);
}

interface DetachedEvent {
  readonly standalone: Event;
  readonly entry: IcsOverride;
}

function readCalendar(
  component: Component,
  index: number,
  calendars: Calendar[],
  events: Event[],
  overrides: IcsOverride[],
  detached: DetachedEvent[] | undefined,
  omitExtraValue: OmitExtraValue | undefined,
): void {
  const reader = new Reader(component, omitExtraValue);

  const id =
    propertyValue(reader.one("x-calendar-id")) ||
    propertyText(component[1], "x-wr-relcalid") ||
    `calendar-${index + 1}`;

  const name = calendarText(reader.one("x-wr-calname")) ?? "Calendar";

  const colour =
    propertyValue(reader.one("x-apple-calendar-color")) ??
    propertyValue(reader.one("color")) ??
    // oxlint-disable-next-line fridgedoor/no-package-color-literals -- Stored fallback for ICS calendars without a colour.
    "#808080";

  const timeZone = ianaZone(propertyValue(reader.one("x-wr-timezone")) ?? "UTC") ?? "UTC";

  const found = reader.extra(
    ([name, properties]) =>
      name !== "vevent" &&
      !(name === "vtimezone" && propertyText(properties, generatedMarker) === "1"),
  );

  const properties = [...(found?.properties ?? [])];

  for (const property of fileDefaults) {
    if (!properties.some(([name]) => name === property[0])) properties.push(property);
  }

  calendars.push(Calendar.make({ id, name, colour, timeZone, extra: { ...found, properties } }));

  const zones = new Map<string, ICAL.Timezone>();
  const children: Component[] = [];
  const masters = new Set<string>();

  for (const child of component[2]) {
    const [kind, props] = child;

    if (kind === "vtimezone") {
      const tzid = propertyText(props, "tzid");

      if (tzid !== undefined) zones.set(tzid, new ICAL.Timezone(new ICAL.Component([...child])));
    }

    if (kind === "vevent") {
      children.push(child);
      const uid = propertyText(props, "uid");

      if (uid !== undefined && !props.some(([name]) => name === "recurrence-id")) {
        if (masters.has(uid)) throw new IcsError({ message: `Repeated master UID: ${uid}` });
        masters.add(uid);
      }
    }
  }

  for (const child of children) {
    const uid = propertyText(child[1], "uid");

    const hasRecurrenceId = child[1].some(([name]) => name === "recurrence-id");
    const isOverride = uid !== undefined && masters.has(uid) && hasRecurrenceId;
    const item = readEvent(child, id, zones, !isOverride, omitExtraValue);

    if ("override" in item) overrides.push(item);
    else if (detached !== undefined && hasRecurrenceId) {
      const entry = readEvent(child, id, zones, false, omitExtraValue);

      if ("override" in entry) detached.push({ standalone: item, entry });
    } else events.push(item);
  }
}

/**
 * Decode one or more VCALENDAR objects, preserving unmodelled ICS fields.
 * A TZID without a known name or VTIMEZONE definition is interpreted in UTC.
 * Malformed calendar data returns IcsError.
 *
 * @example
 * import { parse } from "@fridgedoor/calendar/ics";
 *
 * const result = parse([
 *   "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Example//EN",
 *   "BEGIN:VEVENT", "UID:meeting", "DTSTART:20260101T090000Z",
 *   "DTSTAMP:20251201T000000Z", "END:VEVENT", "END:VCALENDAR", "",
 * ].join("\r\n"));
 */
export function parse(text: string): Result.Result<IcsDocument, IcsError> {
  return parseDocument(text);
}

/** Keep both interpretations of a detached VEVENT. When filtering sensitive values, omit passthrough references and reject references in event data. */
export function parseForImport(text: string, omitExtraValue?: OmitExtraValue) {
  const detached: DetachedEvent[] = [];

  return Result.flatMap(parseDocument(text, detached, omitExtraValue), (document) => {
    if (
      omitExtraValue !== undefined &&
      (containsOmittedValue([document.events, document.overrides], omitExtraValue) ||
        detached.some(({ standalone, entry }) =>
          containsOmittedValue([standalone, entry], omitExtraValue),
        ))
    ) {
      return Result.fail(
        new IcsError({ reason: "feedReference", message: "Feed address found in event data" }),
      );
    }

    return Result.succeed({ ...document, detached });
  });
}

function parseDocument(
  text: string,
  detached?: DetachedEvent[],
  omitExtraValue?: OmitExtraValue,
): Result.Result<IcsDocument, IcsError> {
  try {
    const decoded = decodeComponents(parseCalendarText(text.replace(/^\uFEFF/, "")));
    const components = isComponent(decoded) ? [decoded] : decoded;
    const calendars: Calendar[] = [];
    const events: Event[] = [];
    const overrides: IcsOverride[] = [];

    for (const component of components) {
      if (component[0] !== "vcalendar") throw new IcsError({ message: "Expected VCALENDAR" });
      readCalendar(
        component,
        calendars.length,
        calendars,
        events,
        overrides,
        detached,
        omitExtraValue,
      );
    }

    if (calendars.length === 0) throw new IcsError({ message: "Expected VCALENDAR" });

    if (new Set(calendars.map(({ id }) => id)).size !== calendars.length) {
      throw new IcsError({ message: "Duplicate calendar IDs" });
    }

    return Result.succeed({ calendars, events, overrides });
  } catch (error) {
    if (error instanceof IcsError) return Result.fail(error);

    if (error instanceof RRuleError || Schema.isSchemaError(error))
      return Result.fail(new IcsError({ message: error.message }));

    if (error instanceof Error && SchemaIssue.isIssue(error.cause))
      return Result.fail(new IcsError({ message: new Schema.SchemaError(error.cause).message }));
    throw error;
  }
}

function parseCalendarText(text: string) {
  try {
    return ICAL.parse(text);
  } catch (error) {
    if (
      error instanceof ICAL.parse.ParserError ||
      (error instanceof Error && error.constructor === Error && icalValueError.test(error.message))
    )
      throw new IcsError({ message: error.message });
    throw error;
  }
}

function isComponent(value: Component | ReadonlyArray<Component>): value is Component {
  return Predicate.isString(value[0]);
}

function property(
  name: string,
  type: string,
  value: Schema.Json,
  extra: Extra | undefined,
  index = 0,
  parameters: typeof Parameters.Type = {},
): Property {
  const saved = extra?.parameters?.find(
    (entry) => entry.name === name && entry.index === index,
  )?.values;

  return [name, { ...saved, ...parameters }, type, value];
}

function timeProperty(
  name: string,
  time: TimeValue,
  extra: Extra | undefined,
  index = 0,
): Property {
  if (isDateValue(time)) return property(name, "date", time.value, extra, index);
  const parameters = isZonedValue(time) ? { tzid: time.timeZone } : {};

  return property(name, "date-time", time.value, extra, index, parameters);
}

function rdateProperty(date: RDate, extra: Extra | undefined, index: number): Property {
  if (!isPeriod(date)) return timeProperty("rdate", date, extra, index);
  const last = date.end?.value ?? date.duration;

  if (last === undefined)
    throw new IcsError({ message: "A recurrence period requires an end or duration" });
  const parameters = isZonedValue(date.start) ? { tzid: date.start.timeZone } : {};

  return property("rdate", "period", [date.start.value, last], extra, index, parameters);
}

function eventProperties(uid: string, details: OccurrencePatch): Property[] {
  const extra = details.extra;
  const props = [property("uid", "text", uid, extra)];

  for (const [name, key] of textFields) {
    const value = details[key] ?? (key === "dtstamp" ? defaultStamp : undefined);

    if (value === undefined) continue;

    const type =
      key === "duration"
        ? "duration"
        : key === "created" || key === "lastModified" || key === "dtstamp"
          ? "date-time"
          : "text";

    props.push(property(name, type, value, extra));
  }

  if (details.start !== undefined) props.push(timeProperty("dtstart", details.start, extra));

  if (details.end !== undefined) props.push(timeProperty("dtend", details.end, extra));

  if (details.status !== undefined)
    props.push(property("status", "text", details.status.toUpperCase(), extra));

  if (details.transparency !== undefined)
    props.push(property("transp", "text", details.transparency.toUpperCase(), extra));

  if (details.sequence !== undefined)
    props.push(property("sequence", "integer", details.sequence, extra));
  details.categories?.forEach((value, index) =>
    props.push(property("categories", "text", value, extra, index)),
  );
  props.push(...(extra?.properties ?? []));

  return props;
}

function extraComponents(extra: Extra | undefined): Component[] {
  return extra?.components?.map((text) => decodeComponent(parseCalendarText(text))) ?? [];
}

/** Check preserved properties and component text with the same codec as export. */
export function validateIcsExtra(extra: Extra | undefined): void {
  if (extra === undefined) return;

  writeComponent(["vcalendar", extra.properties ?? [], extraComponents(extra)], []);
}

function eventComponent(event: Event): Component {
  const extra = event.extra;
  const props = eventProperties(event.uid, event);

  if (event.rrule !== undefined) {
    const rule = ICAL.parse.property(`RRULE:${formatRRule(event.rrule)}`);
    const [, , type, value] = Schema.decodeUnknownSync(ExtraProperty)(rule);

    if (value !== undefined) props.push(property("rrule", type, value, extra));
  }

  event.rdates?.forEach((date, index) => props.push(rdateProperty(date, extra, index)));
  event.exdates?.forEach((time, index) => props.push(timeProperty("exdate", time, extra, index)));

  return ["vevent", props, extraComponents(extra)];
}

function overrideComponent(uid: string, override: Override): Component {
  const details: OccurrencePatch = override.cancelled
    ? { ...override.patch, status: "cancelled" }
    : (override.patch ?? {});

  const props = eventProperties(uid, details);
  props.push(timeProperty("recurrence-id", override.recurrenceId, details.extra));

  return ["vevent", props, extraComponents(details.extra)];
}

function timeZoneReferences(component: Component, references: Set<string>): void {
  for (const [, parameters] of component[1]) {
    const tzid = parameter(parameters, "tzid");

    if (tzid !== undefined) references.add(tzid);
  }

  for (const child of component[2]) timeZoneReferences(child, references);
}

function generatedZone(tzid: string): Component {
  const [name, properties, children] = decodeComponent(ICAL.parse(zoneBlock(tzid)));

  return [
    name,
    [
      ...properties.filter(([name]) => name !== "tzid"),
      property("tzid", "text", tzid, undefined),
      property(generatedMarker, "text", "1", undefined),
    ],
    children,
  ];
}

function serializeCalendar(calendar: Calendar, events: ReadonlyArray<Component>): Component {
  const extra = calendar.extra;
  const properties = [...(extra?.properties ?? [])];

  for (const entry of fileDefaults) {
    if (!properties.some(([name]) => name === entry[0])) properties.push(entry);
  }

  properties.push(
    property("x-calendar-id", "text", calendar.id, extra),
    property("x-wr-calname", "text", calendar.name, extra),
    property("x-wr-timezone", "text", calendar.timeZone, extra),
  );

  const colourProperty = extra?.parameters?.some(({ name }) => name === "color")
    ? "color"
    : "x-apple-calendar-color";

  properties.push(property(colourProperty, "text", calendar.colour, extra));
  const children = extraComponents(extra);
  const present = new Set<string>();

  for (const [type, props] of children) {
    if (type !== "vtimezone") continue;
    const tzid = propertyText(props, "tzid");

    if (tzid !== undefined) present.add(tzid);
  }

  const references = new Set<string>();
  timeZoneReferences(["vcalendar", properties, [...children, ...events]], references);

  for (const tzid of references) {
    if (!present.has(tzid)) children.push(generatedZone(tzid));
  }

  return ["vcalendar", properties, [...children, ...events]];
}

/**
 * Encode calendars and their events as ICS with CRLF and folding at 75 UTF-8
 * octets. A missing DTSTAMP uses the Unix epoch.
 *
 * @throws IcsError for invalid calendar references or unrepresentable ICS values.
 *
 * @example
 * import { serialize } from "@fridgedoor/calendar/ics";
 * import { calendar, event } from "@fridgedoor/calendar/testing";
 *
 * const text = serialize({ calendars: [calendar()], events: [event()], overrides: [] });
 */
export function serialize(document: IcsDocument): string {
  const grouped = new Map<string, Component[]>();

  for (const calendar of document.calendars) {
    if (grouped.has(calendar.id))
      throw new IcsError({ message: `Duplicate calendar ID: ${calendar.id}` });
    grouped.set(calendar.id, []);
  }

  for (const event of document.events)
    requireCalendar(grouped, event.calendarId).push(eventComponent(event));

  for (const override of document.overrides)
    requireCalendar(grouped, override.calendarId).push(
      overrideComponent(override.uid, override.override),
    );
  const lines: string[] = [];

  for (const calendar of document.calendars)
    writeComponent(serializeCalendar(calendar, requireCalendar(grouped, calendar.id)), lines);

  return lines.join("\r\n") + "\r\n";
}

function requireCalendar(grouped: ReadonlyMap<string, Component[]>, id: string): Component[] {
  const events = grouped.get(id);

  if (events === undefined) throw new IcsError({ message: `Unknown calendar ID: ${id}` });

  return events;
}

function writeComponent([name, properties, children]: Component, lines: string[]): void {
  lines.push(`BEGIN:${name.toUpperCase()}`);

  for (const property of properties) {
    foldLine(ICAL.stringify.property([...property], ICAL.design.icalendar, true), lines);
  }

  for (const child of children) writeComponent(child, lines);
  lines.push(`END:${name.toUpperCase()}`);
}

function foldLine(line: string, lines: string[]): void {
  let text = "";
  let bytes = 0;

  for (const character of line) {
    const code = character.codePointAt(0) ?? 0;
    const width = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;

    if (bytes + width > 75) {
      lines.push(text);
      text = " ";
      bytes = 1;
    }

    text += character;
    bytes += width;
  }

  lines.push(text);
}
