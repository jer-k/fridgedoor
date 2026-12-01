import type { Component } from "@effect/ui";
import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Schema } from "effect";
import { DateString, TimeZone, UtcDateTime } from "../model-entry.ts";
import { DisplayMonth, WeekdayIndex } from "./month-dates.ts";

/** Controlled Gregorian month and day selection, with optional busy dates and translated labels. */
export const MiniMonthProps = Schema.Struct({
  month: DisplayMonth,
  selectedDay: Schema.optionalKey(DateString),
  busyDays: Schema.optionalKey(Schema.Array(DateString)),
  zone: TimeZone,
  locale: Schema.String,
  now: UtcDateTime,
  weekStartsOn: Schema.optionalKey(WeekdayIndex),
  labels: Schema.optionalKey(
    Schema.Struct({
      previous: Schema.optionalKey(Schema.String),
      next: Schema.optionalKey(Schema.String),
      hasEvents: Schema.optionalKey(Schema.String),
    }),
  ),
});

/** Decoded MiniMonth inputs. */
export type MiniMonthProps = typeof MiniMonthProps.Type;

/** Day activation and requests to display another month. */
export const MiniMonthEvents = UiSchema.TaggedEnum({
  PressedDay: { day: DateString },
  RequestedMonth: { month: DisplayMonth },
});

/** A decoded MiniMonth event. */
export type MiniMonthEvents = typeof MiniMonthEvents.Type;

/** Messages adapted from UI Kit Calendar events. */
export const MiniMonthMessage = UiSchema.TaggedEnum({
  PressedDay: { day: DateString },
  RequestedMonth: { month: DisplayMonth },
});

/** Shared headless definition for the navigator and interaction tests. */
export const MiniMonthDef = Html.component({
  name: "MiniMonth",
  props: MiniMonthProps,
  model: Schema.Struct({}),
  message: MiniMonthMessage,
  events: MiniMonthEvents,
  restore: false,
});

/** The MiniMonth `init` and `update` handlers that miniMonthBehavior provides. */
export type MiniMonthBehavior = {
  readonly init: () => object;
  readonly update: {
    readonly [Tag in (typeof MiniMonthMessage.Type)["_tag"]]: (
      context: Component.Update<
        object,
        typeof MiniMonthMessage.Type,
        MiniMonthEvents,
        MiniMonthProps
      >,
      message: Extract<typeof MiniMonthMessage.Type, { readonly _tag: Tag }>,
    ) => Component.Step<object, typeof MiniMonthMessage.Type, MiniMonthEvents>;
  };
};

/** Wrapper behavior shared with the MiniMonth story. */
export const miniMonthBehavior: MiniMonthBehavior = {
  init: () => ({}),
  update: {
    PressedDay: ($, { day }) => $.emit(MiniMonthEvents.PressedDay({ day })),
    RequestedMonth: ($, { month }) => $.emit(MiniMonthEvents.RequestedMonth({ month })),
  },
};
