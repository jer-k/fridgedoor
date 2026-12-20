import type { Component } from "effect/ui";
import { Command, Query, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Clock, Effect, Option, Queue, Schema, Stream } from "effect";
import { addDays, dayIntervals, localDay, slotInstant, wallMinutes } from "../layout-dates.ts";
import {
  allDayLanes,
  dayColumns,
  dayOverflow,
  nowPosition,
  type DayColumn,
  type LayoutItem,
} from "../layout.ts";
import {
  TimeGridChangeRequest,
  TimeGridOccurrenceTarget as OccurrenceTarget,
} from "./time-grid-change.ts";
import { TimeGridChangeDraft, TimeGridChangeSource } from "./time-grid-change.ts";
import { TimeGridPointerResult } from "./time-grid-pointer.ts";
import { clampDisplayDay } from "./month-dates.ts";
import { DateString, UtcDateTime, type Occurrence } from "../model-entry.ts";
import { AgendaProps, dayKey, identity, occurrenceKey, occurrenceTarget } from "./agenda-state.ts";

const SlotTarget = Schema.Struct({ day: DateString, minutes: Schema.Int });

const OverflowTarget = Schema.Struct({ day: DateString, hiddenCount: Schema.Int });

const NavigationKey = Schema.Literals([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
  "PageUp",
  "PageDown",
]);

/** The controlled inputs for a 1–7 day time grid, starting on a Gregorian date. */
export const TimeGridProps = Schema.Struct({
  occurrences: AgendaProps.fields.occurrences,
  zone: AgendaProps.fields.zone,
  locale: AgendaProps.fields.locale,
  view: Schema.Literals(["week", "day"]),
  startDay: DateString,
  pageNavigation: Schema.optionalKey(Schema.Boolean),
  dayCount: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 7 }))),
  slotMinutes: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1440 })),
  ),
  scrollToHour: Schema.optionalKey(
    Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 24 })),
  ),
  scrollToCurrentDay: Schema.optionalKey(Schema.Boolean),
  fitTimedEvents: Schema.optionalKey(Schema.Boolean),
  maxAllDayLanes: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
  selectedDay: Schema.optionalKey(DateString),
  selectedOccurrence: AgendaProps.fields.selectedOccurrence,
  editableOccurrenceIds: Schema.optionalKey(Schema.Array(Schema.String)),
  editableOccurrenceVersions: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  selectedSlot: Schema.optionalKey(SlotTarget),
  labels: Schema.optionalKey(
    Schema.Struct({
      grid: Schema.optionalKey(Schema.String),
      scroll: Schema.optionalKey(Schema.String),
      allDay: Schema.optionalKey(Schema.String),
      scrollToNow: Schema.optionalKey(Schema.String),
      overflow: Schema.optionalKey(Schema.String),
      groupedEvents: Schema.optionalKey(Schema.String),
      groupedEventsA11y: Schema.optionalKey(Schema.String),
      resize: Schema.optionalKey(Schema.String),
      moveTo: Schema.optionalKey(Schema.String),
      endAt: Schema.optionalKey(Schema.String),
    }),
  ),
});

/** Decoded TimeGrid inputs. */
export type TimeGridProps = typeof TimeGridProps.Type;

/** Latest clock reading, roving tab stop and in-flight pointer proposal. */
export const TimeGridModel = Schema.Struct({
  now: Schema.NullOr(Schema.Finite),
  clockKey: Schema.NullOr(Schema.String),
  tabStop: Schema.NullOr(Schema.String),
  dayLaneFits: Schema.optionalKey(Schema.Record(Schema.String, Schema.Finite)),
  draft: Schema.optionalKey(Schema.NullOr(TimeGridChangeDraft)),
});

/** Decoded TimeGrid state. */
export type TimeGridModel = typeof TimeGridModel.Type;

const DayPress = { day: DateString, groupKey: Schema.optionalKey(Schema.String) };

/**
 * Native presses and controlled week navigation requests emitted by TimeGrid.
 * RequestedWeek carries the destination day and, for a focused slot, its wall-clock minutes.
 * PressedDay carries the opener key when a timed group was pressed.
 * PressedOccurrence carries a segment index for subsequent buttons on the same day.
 */
export const TimeGridEvents = UiSchema.TaggedEnum({
  RequestedWeek: { startDay: DateString, day: DateString, minutes: Schema.optionalKey(Schema.Int) },
  PressedDay: DayPress,
  PressedSlot: { ...SlotTarget.fields, instant: UtcDateTime },
  PressedOccurrence: OccurrenceTarget.fields,
  PressedOverflow: OverflowTarget.fields,
  RequestedOccurrenceChange: TimeGridChangeRequest.fields,
  RequestedOccurrenceResize: OccurrenceTarget.fields,
});

/** Messages accepted by TimeGrid. */
export const TimeGridMessage = UiSchema.TaggedEnum({
  PressedDay: DayPress,
  PressedSlot: SlotTarget.fields,
  PressedOccurrence: OccurrenceTarget.fields,
  PressedOverflow: OverflowTarget.fields,
  FocusedTarget: { key: Schema.String },
  MeasuredEventLanes: { day: DateString, lanes: Schema.Finite },
  RemovedFocusedEvent: { day: DateString, key: Schema.String },
  PressedKey: { key: Schema.String, move: NavigationKey },
  Ticked: { clockKey: Schema.String, now: Schema.Finite },
  ReadScrollTime: { clockKey: Schema.String, now: Schema.Finite },
  RequestedScrollToNow: {},
  PressedResize: OccurrenceTarget.fields,
  TrackedPointer: { result: TimeGridPointerResult },
});

interface MeasuredBox {
  getBoundingClientRect(): { readonly top: number; readonly height: number };
}

interface ScrollBox extends MeasuredBox {
  matches?(selector: string): boolean;
  scrollTop: number;
  readonly clientHeight: number;
}

interface HorizontalBox {
  getBoundingClientRect(): { readonly left: number; readonly right: number };
}

interface HorizontalFrame extends HorizontalBox {
  matches?(selector: string): boolean;
  scrollLeft: number;
  readonly clientLeft: number;
  readonly clientWidth: number;
  readonly scrollWidth: number;
}

/** Ref for the nested scrolling element. */
export const TimeGridScrollerRef = Renderer.ref<ScrollBox>("TimeGridScroller");

/** Ref for the axis element spanning exactly 1440 wall-clock minutes. */
export const TimeGridAxisRef = Renderer.ref<MeasuredBox>("TimeGridAxis");

/** Ref for the frame when the consumer opts into horizontal scrolling. */
export const TimeGridFrameRef = Renderer.ref<HorizontalFrame>("TimeGridFrame");

/** Ref family for the columns inside the scrolling frame. */
export const TimeGridColumnRef = Renderer.ref<HorizontalBox>("TimeGridColumn");

/** Ref family for buttons participating in roving focus. */
export const TimeGridTargetRef = Renderer.ref("TimeGridTarget");

/** Reveal the largest visible portion of the column with the smallest horizontal move. */
function revealColumn(frame: HorizontalFrame, column: HorizontalBox) {
  if (
    !("getBoundingClientRect" in frame) ||
    !("getBoundingClientRect" in column) ||
    frame.scrollWidth <= frame.clientWidth
  )
    return;

  const left = frame.getBoundingClientRect().left + frame.clientLeft;
  const bounds = column.getBoundingClientRect();
  const leftDelta = bounds.left - left;
  const rightDelta = bounds.right - (left + frame.clientWidth);

  if (leftDelta > 0 && rightDelta > 0) {
    frame.scrollLeft += Math.min(leftDelta, rightDelta);
  } else if (leftDelta < 0 && rightDelta < 0) {
    frame.scrollLeft += Math.max(leftDelta, rightDelta);
  }
}

/** Scroll to a wall-clock position and optionally reveal a day in the grid's own frame. */
export const ScrollTimeGrid = Command.make(
  "ScrollTimeGrid",
  {
    args: {
      minutes: Schema.Finite,
      day: Schema.optionalKey(DateString),
      skipWhenFocused: Schema.optionalKey(Schema.Boolean),
    },
  },
  ({ minutes, day, skipWhenFocused }) =>
    Renderer.Refs.use((refs) =>
      Effect.gen(function* () {
        const viewport = yield* refs.lookup(TimeGridScrollerRef);
        const axis = yield* refs.lookup(TimeGridAxisRef);

        if (Option.isNone(viewport) || Option.isNone(axis)) return;

        const scroller = viewport.value;

        if (!("getBoundingClientRect" in scroller) || !("getBoundingClientRect" in axis.value))
          return;

        const frame = day === undefined ? Option.none() : yield* refs.lookup(TimeGridFrameRef);

        const column =
          day === undefined ? Option.none() : yield* refs.lookup(TimeGridColumnRef.at(day));

        if (!skipWhenFocused || !scroller.matches?.(":focus-within")) {
          const bounds = axis.value.getBoundingClientRect();
          scroller.scrollTop +=
            bounds.top -
            scroller.getBoundingClientRect().top +
            (bounds.height * minutes) / 1440 -
            scroller.clientHeight / 4;
        }

        if (
          Option.isSome(frame) &&
          Option.isSome(column) &&
          (!skipWhenFocused || !frame.value.matches?.(":focus-within"))
        ) {
          revealColumn(frame.value, column.value);
        }
      }),
    ),
);

/** Check whether a key is used for grid navigation. */
export const isNavigationKey = Schema.is(NavigationKey);

function dates(props: TimeGridProps) {
  return Array.from({ length: props.dayCount ?? (props.view === "week" ? 7 : 1) }, (_, index) =>
    addDays(props.startDay, index),
  );
}

function clockKey(props: TimeGridProps) {
  return JSON.stringify([props.zone, props.startDay, dates(props).length]);
}

function revisionOf(props: TimeGridProps, occurrence: Occurrence) {
  return JSON.stringify([
    clockKey(props),
    props.editableOccurrenceVersions?.[identity(occurrence)],
    occurrence,
  ]);
}

/** Whether the editable occurrence still matches the snapshot used for this draft. */
export function currentDraft(
  props: TimeGridProps,
  draft: typeof TimeGridChangeDraft.Type | null | undefined,
) {
  if (draft == null) return null;

  const id = JSON.stringify([draft.source.calendarId, draft.source.occurrenceId]);

  if (props.editableOccurrenceIds?.includes(id) !== true) return null;

  const entry = props.occurrences.find(({ occurrence }) => identity(occurrence) === id);

  return entry && revisionOf(props, entry.occurrence) === draft.revision ? draft : null;
}

/** Resolve which endpoints this rendered segment can manipulate. */
export function changeSource(
  props: TimeGridProps,
  item: LayoutItem,
  source: typeof OccurrenceTarget.Type,
): typeof TimeGridChangeSource.Type | undefined {
  const { occurrence } = item;

  if (props.editableOccurrenceIds?.includes(identity(occurrence)) !== true) return undefined;

  const revision = revisionOf(props, occurrence);

  if (!("startInstant" in occurrence)) {
    return { source, revision, allDay: true, move: { day: occurrence.start.value, minutes: 0 } };
  }

  if (!("top" in item)) return undefined;

  const start = Date.parse(occurrence.startInstant);
  const end = Date.parse(occurrence.endInstant);
  const day = source.day;
  const endDay = localDay(end, props.zone);
  const endMinute = wallMinutes(end, props.zone);
  const midnightEnd = endMinute === 0 && endDay === addDays(day, 1);
  const move = !item.continuesBefore && localDay(start, props.zone) === day;
  const resize = !item.continuesAfter && (endDay === day || midnightEnd);

  return {
    source,
    revision,
    allDay: false,
    ...(move && { move: { day, minutes: wallMinutes(start, props.zone) } }),
    ...(resize && { resize: { day, minutes: midnightEnd ? 1440 : endMinute } }),
  };
}

/** Identify a slot within the grid. */
export function slotKey(day: string, minutes: number) {
  return JSON.stringify([day, minutes]);
}

/** Identify the exact occurrence button, including any subsequent segment on its day. */
export function timeGridOccurrenceKey(target: typeof OccurrenceTarget.Type) {
  const key = occurrenceKey(target);

  return target.segment === undefined ? key : JSON.stringify([key, target.segment]);
}

function overflowKey(day: string) {
  return JSON.stringify([day, "overflow"]);
}

interface TimedEvent {
  readonly item: DayColumn;
  readonly key: string;
  readonly target: typeof OccurrenceTarget.Type;
  readonly minutes: number;
}

function fitEvents(events: ReadonlyArray<TimedEvent>, day: string, lanes: number) {
  const visible: Array<TimedEvent> = [];

  const groups: Array<{
    readonly key: string;
    readonly minutes: number;
    readonly members: ReadonlyArray<TimedEvent>;
    readonly count: number;
    readonly end: number;
    readonly intervalEnd: number;
  }> = [];

  let members: Array<TimedEvent> = [];
  let end = 0;

  const finish = () => {
    const first = members[0];

    if (first === undefined) return;

    const count =
      members.length === 1 ? 1 : new Set(members.map(({ item }) => identity(item.occurrence))).size;

    if (count > 1 && members.some(({ item }) => item.columnSpan * lanes < item.columnCount)) {
      const minutes = first.minutes;
      const key = JSON.stringify([day, "timed-group", minutes]);

      const intervalEnd = members.reduce(
        (latest, { item }) => Math.max(latest, item.top + item.intervalHeight),
        minutes,
      );

      groups.push({ key, minutes, members, count, end, intervalEnd });
    } else {
      visible.push(...members);
    }

    members = [];
  };

  for (const event of events) {
    if (event.minutes >= end) finish();

    end = Math.max(end, event.minutes + event.item.height);
    members.push(event);
  }

  finish();

  return { visible, groups };
}

/** Derive the time grid's packed rectangles and keyboard order. */
export function gridOf(props: TimeGridProps, dayLaneFits?: TimeGridModel["dayLaneFits"]) {
  const days = dates(props);
  const step = props.slotMinutes ?? 30;
  const occurrences = props.occurrences.map(({ occurrence }) => occurrence);
  const lanes = allDayLanes(occurrences, days, props.zone);
  const maxLanes = props.maxAllDayLanes ?? 2;
  const overflow = dayOverflow(lanes, maxLanes);

  const strip = lanes.items.flatMap((item) => {
    const day = days[item.column];

    if (day === undefined || item.lane >= maxLanes) return [];

    const target = occurrenceTarget(day, item.occurrence);

    return { item, day, key: timeGridOccurrenceKey(target), target };
  });

  const inStrip = new Set(lanes.items.map(({ occurrence }) => identity(occurrence)));
  const timed = occurrences.filter((occurrence) => !inStrip.has(identity(occurrence)));

  return {
    step,
    strip,
    days: days.map((day, index) => {
      const slots = Array.from({ length: Math.ceil(1440 / step) }, (_, row) => {
        const minutes = row * step;

        return { key: slotKey(day, minutes), minutes };
      });

      const segmentCounts = new Map<string, number>();

      const entries = dayColumns(timed, day, props.zone, { minHeight: step }).map((item) => {
        const target = occurrenceTarget(day, item.occurrence);
        const id = occurrenceKey(target);
        const segment = segmentCounts.get(id) ?? 0;
        segmentCounts.set(id, segment + 1);
        const press = segment === 0 ? target : { ...target, segment };

        return { item, key: timeGridOccurrenceKey(press), target: press, minutes: item.top };
      });

      const lanes = props.fitTimedEvents === true ? dayLaneFits?.[day] : undefined;

      const { visible: events, groups } =
        lanes === undefined ? { visible: entries, groups: [] } : fitEvents(entries, day, lanes);

      const hiddenCount = overflow[index]?.hiddenCount ?? 0;

      const beforeTimeline = [
        { key: dayKey(day) },
        ...strip.filter((bar) => bar.day === day).map(({ key }) => ({ key })),
        ...(hiddenCount > 0 ? [{ key: overflowKey(day) }] : []),
      ];

      const timeline = [...slots, ...events, ...groups].sort((a, b) => a.minutes - b.minutes);

      return {
        day,
        slots,
        events,
        groups,
        eventColumnCount: entries.reduce((count, { item }) => Math.max(count, item.columnCount), 0),
        hiddenCount,
        overflowKey: overflowKey(day),
        targets: [...beforeTimeline.map(({ key }) => ({ key, minutes: undefined })), ...timeline],
      };
    }),
  };
}

function destination(
  { props, model }: Component.Update<TimeGridModel, TimeGridMessage, TimeGridEvents, TimeGridProps>,
  key: string,
  move: typeof NavigationKey.Type,
) {
  const { days, step } = gridOf(props, model.dayLaneFits);
  const group = days.findIndex(({ targets }) => targets.some((target) => target.key === key));
  const day = days[group];

  if (day === undefined) return undefined;

  const index = day.targets.findIndex((target) => target.key === key);

  switch (move) {
    case "ArrowUp":
      return day.targets[index - 1]?.key;
    case "ArrowDown":
      return day.targets[index + 1]?.key;
    case "ArrowLeft":
    case "ArrowRight": {
      const next = days[group + (move === "ArrowLeft" ? -1 : 1)];

      if (next === undefined) return undefined;

      const minutes = day.targets[index]?.minutes;

      return minutes === undefined
        ? dayKey(next.day)
        : slotKey(next.day, Math.floor(minutes / step) * step);
    }

    case "PageUp":
    case "PageDown":
      return;
    case "Home":
      return dayKey(day.day);
    case "End":
      return day.targets.at(-1)?.key;
  }
}

function scroll(props: TimeGridProps, now: number | null, initial = false) {
  const today = now === null ? undefined : localDay(now, props.zone);
  const day = today !== undefined && dates(props).includes(today) ? today : undefined;
  const minutes = now !== null && day !== undefined ? nowPosition(now, day, props.zone) : undefined;

  return ScrollTimeGrid.make({
    minutes: minutes ?? 60 * (props.scrollToHour ?? 7),
    ...(props.scrollToCurrentDay === true && day !== undefined && { day }),
    ...(initial && { skipWhenFocused: true }),
  }).pipe(Command.asNoop);
}

/** Read the current clock when the user activates the scroll control. */
export const ReadTimeGridScrollTime = Command.make(
  "ReadTimeGridScrollTime",
  { args: { clockKey: Schema.String } },
  ({ clockKey }) =>
    Effect.map(Clock.currentTimeMillis, (now) => TimeGridMessage.ReadScrollTime({ clockKey, now })),
);

const clockVisibility = Stream.unwrap(
  Effect.map(Query.Visibility, (signal) =>
    Stream.callback<boolean>((queue) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          Queue.offerUnsafe(queue, signal.get());

          return signal.subscribe((visible) => Queue.offerUnsafe(queue, visible));
        }),
        (unsubscribe) => Effect.sync(unsubscribe),
      ),
    ),
  ),
);

const minuteMs = 60_000;

const maxTimerMs = 2 ** 31 - 1;

/** Use actual date boundaries, including midnight gaps and dates interrupted by a fold. */
function nextClockWake(days: ReadonlyArray<string>, zone: string, now: number) {
  if (days.includes(localDay(now, zone))) return (Math.floor(now / minuteMs) + 1) * minuteMs;

  const nextStart = days
    .flatMap((day) => dayIntervals(day, zone))
    .reduce((next, { from }) => (from > now ? Math.min(next, from) : next), Infinity);

  return Number.isFinite(nextStart) ? Math.min(nextStart, now + maxTimerMs) : undefined;
}

function visibleClock(key: string, days: ReadonlyArray<string>, zone: string) {
  return Stream.unfold<number | null, typeof TimeGridMessage.cases.Ticked.Type, never, never>(
    null,
    (previous) =>
      Effect.gen(function* () {
        if (previous !== null) {
          const wake = nextClockWake(days, zone, previous);

          if (wake === undefined) return;

          const now = yield* Clock.currentTimeMillis;
          yield* Effect.sleep(Math.max(0, wake - now));
        }

        const now = yield* Clock.currentTimeMillis;

        return [TimeGridMessage.Ticked({ clockKey: key, now }), now];
      }),
  );
}

/** Shared definition for the TimeGrid parts and interaction tests. */
export const TimeGridDef = Html.component({
  name: "TimeGrid",
  props: TimeGridProps,
  model: TimeGridModel,
  message: TimeGridMessage,
  events: TimeGridEvents,
  restore: false,
});

type TimeGridMessage = typeof TimeGridMessage.Type;

type TimeGridEvents = typeof TimeGridEvents.Type;

type TimeGridBehavior = {
  readonly init: ReturnType<typeof TimeGridDef.init<TimeGridModel>>;
  readonly subscriptions: ReturnType<
    typeof TimeGridDef.subscriptions<Subscription.Subscription<TimeGridMessage>>
  >;
  readonly update: (
    context: Component.Update<TimeGridModel, TimeGridMessage, TimeGridEvents, TimeGridProps>,
    message: TimeGridMessage,
  ) => TimeGridModel | Component.Step<TimeGridModel, TimeGridMessage, TimeGridEvents>;
};

/** TimeGrid's clock, focus, activation and scrolling behavior. */
export const timeGridBehavior: TimeGridBehavior = {
  init: TimeGridDef.init(() => ({ now: null, clockKey: null, tabStop: null })),
  subscriptions: TimeGridDef.subscriptions(({ props }) => {
    const key = clockKey(props);
    const days = dates(props);
    const { zone } = props;

    return [
      Subscription.make("TimeGridClock", key, (key) =>
        clockVisibility.pipe(
          Stream.switchMap((visible) => (visible ? visibleClock(key, days, zone) : Stream.empty)),
        ),
      ),
    ];
  }),
  update: TimeGridDef.update({
    Ticked: ($, { clockKey: key, now }) => {
      if (key !== clockKey($.props)) return $.model;

      const next = $.evolve({ now, clockKey: key });

      return $.model.now === null ? next.run(scroll($.props, now, true)) : next;
    },
    RequestedScrollToNow: ($) =>
      $.run(ReadTimeGridScrollTime.make({ clockKey: clockKey($.props) })),
    ReadScrollTime: ($, { clockKey: key, now }) =>
      key === clockKey($.props)
        ? $.evolve({ now, clockKey: key }).run(scroll($.props, now))
        : $.model,
    PressedDay: ($, event) => $.emit(TimeGridEvents.PressedDay(event)),
    PressedSlot: ($, { day, minutes }) =>
      $.emit(
        TimeGridEvents.PressedSlot({
          day,
          minutes,
          instant: slotInstant(day, minutes, $.props.zone).replace(".000Z", "Z"),
        }),
      ),
    PressedOccurrence: ($, event) => $.emit(TimeGridEvents.PressedOccurrence(event)),
    PressedResize: ($, source) => {
      const id = JSON.stringify([source.calendarId, source.occurrenceId]);

      return $.props.editableOccurrenceIds?.includes(id) === true
        ? $.emit(TimeGridEvents.RequestedOccurrenceResize(source))
        : $.model;
    },
    TrackedPointer: ($, { result }) => {
      if (TimeGridPointerResult.is("OpenedDenseGroup")(result))
        return $.emit(TimeGridEvents.PressedDay({ day: result.day }));

      const draft = currentDraft($.props, result.draft);

      if (TimeGridPointerResult.is("Previewed")(result)) return $.evolve({ draft });

      const cleared = $.evolve({ draft: null });

      return draft === null
        ? cleared
        : cleared.emit(
            TimeGridEvents.RequestedOccurrenceChange({
              source: draft.source,
              change: draft.change,
            }),
          );
    },
    PressedOverflow: ($, { day, hiddenCount }) =>
      $.emit(TimeGridEvents.PressedOverflow({ day, hiddenCount })),
    FocusedTarget: ($, { key }) => $.evolve({ tabStop: key }),
    MeasuredEventLanes: ($, { day, lanes }) =>
      $.model.dayLaneFits?.[day] === lanes
        ? $.model
        : $.evolve({ dayLaneFits: { ...$.model.dayLaneFits, [day]: lanes } }),
    RemovedFocusedEvent: ($, { day, key }) => {
      if ($.model.tabStop !== key) return $.model;

      const column = gridOf($.props, $.model.dayLaneFits).days.find((entry) => entry.day === day);

      if (column === undefined) return $.model;

      const replacement = column.targets.some((target) => target.key === key)
        ? key
        : (column.groups.find(({ members }) => members.some((member) => member.key === key))?.key ??
          dayKey(day));

      return $.evolve({ tabStop: replacement }).run(
        HtmlCommand.Focus.make({
          ref: TimeGridTargetRef.at(replacement),
          options: { preventScroll: true },
        }).pipe(Command.asNoop),
      );
    },
    PressedKey: ($, { key, move }) => {
      if (move === "PageUp" || move === "PageDown") {
        if ($.props.view !== "week" || $.props.pageNavigation !== true) return $.model;

        const offset = move === "PageUp" ? -7 : 7;
        const startDay = addDays($.props.startDay, offset);

        if (clampDisplayDay(startDay) !== startDay) return $.model;

        const source = gridOf($.props, $.model.dayLaneFits).days.find(({ targets }) =>
          targets.some((target) => target.key === key),
        );

        if (source === undefined) return $.model;

        const day = addDays(source.day, offset);
        const slot = source.slots.find((slot) => slot.key === key);

        return $.emit(
          TimeGridEvents.RequestedWeek(
            slot === undefined ? { startDay, day } : { startDay, day, minutes: slot.minutes },
          ),
        );
      }

      const target = destination($, key, move);

      return target === undefined || target === key
        ? $.model
        : $.run(HtmlCommand.Focus.make({ ref: TimeGridTargetRef.at(target) }).pipe(Command.asNoop));
    },
  }),
};
