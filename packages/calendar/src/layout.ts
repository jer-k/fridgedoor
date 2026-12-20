import { addDays, dayIntervals, localDay, wallMinutes } from "./layout-dates.ts";
import type { Occurrence } from "./model-entry.ts";

/** Sunday is 0, Saturday is 6. A supported locale's week rules take precedence. */
export interface MonthWeekOptions {
  readonly weekStartsOn?: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  readonly locale?: string;
}

/** An inclusive first date and exclusive end date, both Gregorian YYYY-MM-DD. */
export interface LayoutRange {
  readonly from: string;
  readonly to: string;
}

/** An occurrence clipped to its display date or week row. */
export interface LayoutItem {
  readonly occurrence: Occurrence;
  readonly allDay: boolean;
  readonly continuesBefore: boolean;
  readonly continuesAfter: boolean;
}

/** A timed rectangle on a 1440-minute wall-clock axis, with height measured in elapsed minutes. */
export interface DayColumn extends LayoutItem {
  readonly top: number;
  readonly height: number;
  readonly intervalHeight: number;
  readonly column: number;
  readonly columnCount: number;
  readonly columnSpan: number;
}

/** A week-row bar starting at a zero-based date column and spanning one or more dates. */
export interface LaneItem extends LayoutItem {
  readonly lane: number;
  readonly column: number;
  readonly columnSpan: number;
}

/** Lanes for a contiguous row of dates, including dates with no bars. */
export interface WeekLanes {
  readonly days: ReadonlyArray<string>;
  readonly items: ReadonlyArray<LaneItem>;
}

/** Visible bars and number of hidden bars for one date. */
export interface DayOverflow {
  readonly day: string;
  readonly visible: ReadonlyArray<LaneItem>;
  readonly hiddenCount: number;
}

/** A nonempty group of agenda entries for one display date. */
export interface AgendaGroup {
  readonly day: string;
  readonly items: ReadonlyArray<LayoutItem>;
}

interface LocalWeekInfo extends Intl.Locale {
  getWeekInfo?(): { readonly firstDay: number };
  readonly weekInfo?: { readonly firstDay: number };
}

/** Return the 4–6 full weeks covering a Gregorian YYYY-MM month. Without locale week info, use weekStartsOn or Monday. */
export function monthWeeks(
  month: string,
  options: MonthWeekOptions = {},
): ReadonlyArray<ReadonlyArray<string>> {
  const locale: LocalWeekInfo | undefined =
    options.locale === undefined ? undefined : new Intl.Locale(options.locale);

  const info = locale?.getWeekInfo?.() ?? locale?.weekInfo;
  const weekStartsOn = info === undefined ? (options.weekStartsOn ?? 1) : info.firstDay % 7;
  const first = `${month}-01`;
  const next = new Date(first);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const padding = (new Date(first).getUTCDay() - weekStartsOn + 7) % 7;
  const weeks: string[][] = [];

  for (
    let start = addDays(first, -padding);
    Date.parse(start) < next.getTime();
    start = addDays(start, 7)
  ) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(start, index)));
  }

  return weeks;
}

interface Dates {
  readonly first: string;
  readonly last: string;
}

function touchedDates(occurrence: Occurrence, zone: string): Dates {
  if ("startInstant" in occurrence) {
    const start = Date.parse(occurrence.startInstant);
    const end = Date.parse(occurrence.endInstant);

    return { first: localDay(start, zone), last: localDay(Math.max(start, end - 1), zone) };
  }

  const first = occurrence.start.value;
  const end = occurrence.end.value;

  return { first, last: end > first ? addDays(end, -1) : first };
}

function itemFor(occurrence: Occurrence, dates: Dates, from: string, through: string): LayoutItem {
  return {
    occurrence,
    allDay: !("startInstant" in occurrence),
    continuesBefore: dates.first < from,
    continuesAfter: dates.last > through,
  };
}

function compareId(a: LayoutItem, b: LayoutItem): number {
  const { occurrence: first } = a;
  const { occurrence: second } = b;

  return (
    first.event.calendarId.localeCompare(second.event.calendarId) ||
    first.id.localeCompare(second.id)
  );
}

/** Minimum rectangle height in minutes, before clipping to the end of the wall-clock axis. */
export interface DayColumnOptions {
  readonly minHeight?: number;
}

/** Return wall-clock minutes for an instant on this local date. */
export function nowPosition(
  instant: string | number,
  day: string,
  zone: string,
): number | undefined {
  const epoch = Number.isFinite(instant) ? Number(instant) : Date.parse(String(instant));

  return Number.isFinite(epoch) && localDay(epoch, zone) === day
    ? wallMinutes(epoch, zone)
    : undefined;
}

interface TimedSegment extends LayoutItem {
  readonly top: number;
  readonly bottom: number;
  readonly intervalHeight: number;
}

function timedSegment(
  occurrence: Occurrence,
  from: number,
  to: number,
  zone: string,
  minHeight: number,
): TimedSegment | undefined {
  if (!("startInstant" in occurrence)) return undefined;

  const start = Date.parse(occurrence.startInstant);
  const end = Date.parse(occurrence.endInstant);

  if (start >= to || (start === end ? start < from : end <= from)) return undefined;

  const clippedStart = Math.max(start, from);
  const clippedEnd = Math.min(end, to);
  const top = wallMinutes(clippedStart, zone);
  const minutes = (clippedEnd - clippedStart) / 60_000;

  return {
    occurrence,
    allDay: false,
    continuesBefore: start < from,
    continuesAfter: end > to,
    top,
    bottom: Math.min(1440, top + Math.max(minHeight, minutes)),
    intervalHeight: Math.min(1440 - top, minutes),
  };
}

function overlapsColumn(column: ReadonlyArray<TimedSegment>, segment: TimedSegment): boolean {
  let lower = 0;
  let upper = column.length;

  while (lower < upper) {
    const middle = Math.floor((lower + upper) / 2);
    const candidate = column[middle];

    if (candidate !== undefined && candidate.bottom <= segment.top) lower = middle + 1;
    else upper = middle;
  }

  const candidate = column[lower];

  return candidate !== undefined && candidate.top < segment.bottom;
}

/**
 * Pack timed events on a shared 24-hour wall-clock axis. Clip each segment to
 * its local-date interval and limit its elapsed height to the end of the axis.
 * Repeated wall times share a row. Short events reserve at least minHeight
 * minutes (default 1), except where clipped at the bottom of the axis.
 */
export function dayColumns(
  occurrences: ReadonlyArray<Occurrence>,
  day: string,
  zone: string,
  options: DayColumnOptions = {},
): ReadonlyArray<DayColumn> {
  const minHeight = Math.max(0, options.minHeight ?? 1);

  const segments = dayIntervals(day, zone).flatMap(({ from, to }) =>
    occurrences.flatMap((occurrence) => timedSegment(occurrence, from, to, zone, minHeight) ?? []),
  );

  segments.sort((a, b) => a.top - b.top || b.bottom - a.bottom || compareId(a, b));
  const result: DayColumn[] = [];
  let columns: TimedSegment[][] = [];
  let group: Array<{ readonly segment: TimedSegment; readonly column: number }> = [];
  let groupEnd = -Infinity;

  const finishGroup = () => {
    for (const { segment, column } of group) {
      let span = 1;

      for (let index = column + 1; index < columns.length; index++) {
        const next = columns[index];

        if (next === undefined || overlapsColumn(next, segment)) break;

        span++;
      }

      const { top, bottom, ...item } = segment;
      result.push({
        ...item,
        top,
        height: bottom - top,
        column,
        columnCount: columns.length,
        columnSpan: span,
      });
    }
  };

  for (const segment of segments) {
    if (segment.top >= groupEnd) {
      finishGroup();
      columns = [];
      group = [];
      groupEnd = -Infinity;
    }

    const reusable = columns.findIndex((entries) => {
      const previous = entries.at(-1);

      return previous !== undefined && previous.bottom <= segment.top;
    });

    const column = reusable < 0 ? columns.length : reusable;
    const entries = columns[column];

    if (entries === undefined) columns.push([segment]);
    else entries.push(segment);

    group.push({ segment, column });
    groupEnd = Math.max(groupEnd, segment.bottom);
  }

  finishGroup();

  return result;
}

/** Allocate first-fit lanes in a contiguous, ascending week row. Include single-date timed events for a month grid. */
export function allDayLanes(
  occurrences: ReadonlyArray<Occurrence>,
  rangeDays: ReadonlyArray<string>,
  zone: string,
  options: { readonly includeSingleDayTimed?: boolean } = {},
): WeekLanes {
  const from = rangeDays[0];
  const through = rangeDays.at(-1);

  if (from === undefined || through === undefined) return { days: rangeDays, items: [] };

  const indices = new Map(rangeDays.map((day, index) => [day, index]));
  let skippedColumns: number[] | undefined;

  const bars = occurrences.flatMap((occurrence) => {
    const dates = touchedDates(occurrence, zone);

    if (
      "startInstant" in occurrence &&
      dates.first === dates.last &&
      !options.includeSingleDayTimed
    ) {
      return [];
    }

    const column = indices.get(dates.first < from ? from : dates.first);
    const last = indices.get(dates.last > through ? through : dates.last);

    if (column === undefined || last === undefined || last < column) return [];

    const item = itemFor(occurrence, dates, from, through);

    const bar = (start: number, end: number) => ({
      ...item,
      column: start,
      columnSpan: end - start + 1,
      continuesBefore: item.continuesBefore || start > column,
      continuesAfter: item.continuesAfter || end < last,
    });

    if (!("startInstant" in occurrence) || dates.first === dates.last) return [bar(column, last)];

    skippedColumns ??= rangeDays.flatMap((day, index) =>
      dayIntervals(day, zone).length === 0 ? [index] : [],
    );

    const parts = [];
    let start = column;

    for (const skipped of skippedColumns) {
      if (skipped < start || skipped > last) continue;

      if (start < skipped) parts.push(bar(start, skipped - 1));

      start = skipped + 1;
    }

    if (start <= last) parts.push(bar(start, last));

    return parts;
  });

  bars.sort((a, b) => {
    const position = a.column - b.column || b.columnSpan - a.columnSpan;

    if (position !== 0) return position;

    if (options.includeSingleDayTimed) {
      const kind = Number(b.allDay) - Number(a.allDay);

      if (kind !== 0) return kind;

      if ("startInstant" in a.occurrence && "startInstant" in b.occurrence) {
        const time = a.occurrence.startInstant.localeCompare(b.occurrence.startInstant);

        if (time !== 0) return time;
      }
    }

    return compareId(a, b);
  });
  const laneEnds: number[] = [];

  const items = bars.map((bar) => {
    const reusable = laneEnds.findIndex((end) => end <= bar.column);
    const lane = reusable < 0 ? laneEnds.length : reusable;
    laneEnds[lane] = bar.column + bar.columnSpan;

    return { ...bar, lane };
  });

  return { days: rangeDays, items };
}

/** Return bars in the first maxVisible lanes and a count of hidden bars for each date. */
export function dayOverflow(lanes: WeekLanes, maxVisible: number): ReadonlyArray<DayOverflow> {
  return lanes.days.map((day, column) => {
    const visible: LaneItem[] = [];
    let hiddenCount = 0;

    for (const item of lanes.items) {
      if (column < item.column || column >= item.column + item.columnSpan) continue;

      if (item.lane < maxVisible) visible.push(item);
      else hiddenCount++;
    }

    return { day, visible: visible.sort((a, b) => a.lane - b.lane), hiddenCount };
  });
}

/** Group by display date, with all-day items first, then actual start time. Omit dates with no entries. */
export function agendaGroups(
  occurrences: ReadonlyArray<Occurrence>,
  range: LayoutRange,
  zone: string,
): ReadonlyArray<AgendaGroup> {
  const groups = new Map<string, LayoutItem[]>();
  const existingDays = new Map<string, boolean>();

  const exists = (day: string) => {
    const cached = existingDays.get(day);

    if (cached !== undefined) return cached;

    const present = dayIntervals(day, zone).length > 0;
    existingDays.set(day, present);

    return present;
  };

  for (const occurrence of occurrences) {
    const dates = touchedDates(occurrence, zone);
    const first = dates.first < range.from ? range.from : dates.first;

    for (let day = first; day < range.to && day <= dates.last; day = addDays(day, 1)) {
      if ("startInstant" in occurrence && !exists(day)) continue;

      const item = itemFor(occurrence, dates, day, day);
      const entries = groups.get(day);

      if (entries === undefined) groups.set(day, [item]);
      else entries.push(item);
    }
  }

  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, items]) => ({
      day,
      items: items.sort((a, b) => {
        const start = (occurrence: Occurrence) =>
          "startInstant" in occurrence
            ? Date.parse(occurrence.startInstant)
            : Date.parse(occurrence.start.value);

        return (
          Number(b.allDay) - Number(a.allDay) ||
          start(a.occurrence) - start(b.occurrence) ||
          compareId(a, b)
        );
      }),
    }));
}
