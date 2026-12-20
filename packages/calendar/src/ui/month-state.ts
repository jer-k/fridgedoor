import type { Component } from "effect/ui";
import { Command, Renderer, Subscription, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Schema, Stream } from "effect";
import { addDays, localDay } from "../layout-dates.ts";
import { monthWeeks } from "../layout.ts";
import { DateString } from "../model-entry.ts";
import { AgendaProps } from "./agenda-state.ts";
import { shiftMonth } from "../paging.ts";
import { clampDisplayDay, DisplayMonth, firstDisplayDay, WeekdayIndex } from "./month-dates.ts";

/** Controlled month, occurrences and selection, with optional lane, weekday and label settings. */
export const MonthGridProps = Schema.Struct({
  occurrences: AgendaProps.fields.occurrences,
  zone: AgendaProps.fields.zone,
  locale: AgendaProps.fields.locale,
  now: AgendaProps.fields.now,
  selectedDay: AgendaProps.fields.selectedDay,
  selectedOccurrence: AgendaProps.fields.selectedOccurrence,
  month: DisplayMonth,
  weekStartsOn: Schema.optionalKey(WeekdayIndex),
  maxVisible: Schema.optionalKey(Schema.Natural),
  showEventCounts: Schema.optionalKey(Schema.Boolean),
  showWeekNumbers: Schema.optionalKey(Schema.Boolean),
  direction: Schema.optionalKey(Schema.Literals(["ltr", "rtl"])),
  labels: Schema.optionalKey(
    Schema.Struct({
      allDay: Schema.optionalKey(Schema.String),
      continues: Schema.optionalKey(Schema.String),
      week: Schema.optionalKey(Schema.String),
      overflow: Schema.optionalKey(Schema.String),
      overflowLabel: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
      eventCountLabel: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
    }),
  ),
});

/** Decoded MonthGrid inputs. */
export type MonthGridProps = typeof MonthGridProps.Type;

const events = {
  PressedDay: { day: DateString },
  PressedOccurrence: { day: DateString, calendarId: Schema.String, occurrenceId: Schema.String },
  PressedOverflow: { day: DateString },
  RequestedMonth: { month: DisplayMonth, day: DateString },
};

/** Native calendar presses and requests to show a different month from the keyboard. */
export const MonthGridEvents = UiSchema.TaggedEnum(events);

/** Decoded MonthGrid event. */
export type MonthGridEvents = typeof MonthGridEvents.Type;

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

/** Roving date and focus pending acceptance of a month request. */
export const MonthGridModel = Schema.Struct({
  tabStop: Schema.NullOr(DateString),
  pending: Schema.NullOr(Schema.Struct({ day: DateString, fromMonth: DisplayMonth })),
});

/** Native presses, key movement and focus messages consumed by the grid. */
export const MonthGridMessage = UiSchema.TaggedEnum({
  PressedDay: events.PressedDay,
  PressedOccurrence: events.PressedOccurrence,
  PressedOverflow: events.PressedOverflow,
  FocusedDay: { day: DateString },
  LeftGrid: {},
  PressedKey: { day: DateString, move: NavigationKey },
  SyncedMonth: {},
});

/** Ref family for date buttons. */
export const MonthDayRef = Renderer.ref("MonthDay");

/** Determine whether a key belongs to the date grid. */
export const isMonthNavigationKey = Schema.is(NavigationKey);

/** Whole week rows, with an explicit weekday overriding locale defaults. */
export function weeksOf(props: MonthGridProps) {
  return monthWeeks(
    props.month,
    props.weekStartsOn === undefined
      ? { locale: props.locale }
      : { weekStartsOn: props.weekStartsOn },
  );
}

/** Determine the roving tab stop, preferring an in-month selection or today on entry. */
export function tabStopOf(
  props: MonthGridProps,
  model: typeof MonthGridModel.Type,
  days: ReadonlyArray<string>,
) {
  const today = localDay(Date.parse(props.now), props.zone);
  const selected = props.selectedDay;

  if (model.tabStop !== null && days.includes(model.tabStop)) return model.tabStop;

  if (selected?.startsWith(props.month)) return selected;

  return today.startsWith(props.month) ? today : `${props.month}-01`;
}

function dateAfter(props: MonthGridProps, day: string, move: typeof NavigationKey.Type) {
  const weeks = weeksOf(props);
  const week = weeks.find((days) => days.includes(day));
  const forward = props.direction === "rtl" ? -1 : 1;

  switch (move) {
    case "ArrowUp":
      return addDays(day, -7);
    case "ArrowDown":
      return addDays(day, 7);
    case "ArrowLeft":
      return addDays(day, -forward);
    case "ArrowRight":
      return addDays(day, forward);
    case "Home":
      return week?.[0] ?? day;
    case "End":
      return week?.at(-1) ?? day;
    case "PageUp":
      return day.slice(0, 7) <= firstDisplayDay.slice(0, 7) ? firstDisplayDay : shiftMonth(day, -1);
    case "PageDown":
      return shiftMonth(day, 1);
  }
}

const focusDay = (day: string) =>
  HtmlCommand.Focus.make({ ref: MonthDayRef.at(day) }).pipe(Command.asNoop);

/** Shared headless definition for the grid and interaction tests. */
export const MonthGridDef = Html.component({
  name: "MonthGrid",
  props: MonthGridProps,
  model: MonthGridModel,
  message: MonthGridMessage,
  events: MonthGridEvents,
  restore: false,
});

/** The MonthGrid `init` and `update` handlers that monthGridBehavior provides. */
export type MonthGridBehavior = {
  readonly init: () => typeof MonthGridModel.Type;
  readonly update: {
    readonly [Tag in (typeof MonthGridMessage.Type)["_tag"]]: (
      context: Component.Update<
        typeof MonthGridModel.Type,
        typeof MonthGridMessage.Type,
        MonthGridEvents,
        MonthGridProps
      >,
      message: Extract<typeof MonthGridMessage.Type, { readonly _tag: Tag }>,
    ) =>
      | typeof MonthGridModel.Type
      | Component.Step<typeof MonthGridModel.Type, typeof MonthGridMessage.Type, MonthGridEvents>;
  };
  readonly subscriptions: (context: {
    readonly props: MonthGridProps;
    readonly model: typeof MonthGridModel.Type;
  }) => ReadonlyArray<false | undefined | Subscription.Subscription<typeof MonthGridMessage.Type>>;
};

/** Grid interaction logic, independent of the consumer markup. */
export const monthGridBehavior: MonthGridBehavior = {
  init: () => ({ tabStop: null, pending: null }),
  update: {
    PressedDay: ($, { day }) =>
      $.evolve({ pending: null }).emit(MonthGridEvents.PressedDay({ day })),
    PressedOccurrence: ($, { day, calendarId, occurrenceId }) =>
      $.evolve({ pending: null }).emit(
        MonthGridEvents.PressedOccurrence({ day, calendarId, occurrenceId }),
      ),
    PressedOverflow: ($, { day }) =>
      $.evolve({ pending: null }).emit(MonthGridEvents.PressedOverflow({ day })),
    FocusedDay: ($, { day }) => $.evolve({ tabStop: day, pending: null }),
    LeftGrid: ($) => ($.model.pending === null ? $.model : $.evolve({ pending: null })),
    PressedKey: ($, { day, move }) => {
      const target = clampDisplayDay(dateAfter($.props, day, move));
      const month = target.slice(0, 7);
      const visible = weeksOf($.props).some((week) => week.includes(target));
      const paging = move === "PageUp" || move === "PageDown";

      if (target === day) return $.model;

      if (month !== $.props.month && (paging || !visible)) {
        return $.evolve({ pending: { day: target, fromMonth: $.props.month } }).emit(
          MonthGridEvents.RequestedMonth({ month, day: target }),
        );
      }

      return $.evolve({ pending: null }).run(focusDay(target));
    },
    SyncedMonth: ($) => {
      const day = $.model.pending?.day;

      return day?.startsWith($.props.month)
        ? $.evolve({ tabStop: day, pending: null }).run(focusDay(day))
        : $.model;
    },
  },
  subscriptions: ({ props, model }) => [
    model.pending?.day.startsWith(props.month) &&
      Subscription.make("syncedMonth", model.pending.day, () =>
        Stream.make(MonthGridMessage.SyncedMonth()),
      ),
  ],
};
