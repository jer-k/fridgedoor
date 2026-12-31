import { MiniMonth, MiniMonthEvents } from "#components/mini-month";
import { Button } from "#components/ui/button";
import { Dialog } from "#components/ui/dialog";
import { calendar as calendarIcon } from "#components/ui/icons/calendar";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { CalendarDate } from "#domain/calendars/day-range";

const { month } = MiniMonthEvents.cases.RequestedMonth.fields;

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  RequestedMonth: { month },
  PickedDate: { date: CalendarDate },
});

const Events = UiSchema.TaggedEnum({ PickedDate: { date: CalendarDate } });

/**
 * Browse months from the current date and report only a day the user picks.
 * Until the date and time are known, its button is drawn turned off, and it is
 * the same button afterwards, so it keeps focus.
 */
export const JumpToDate = Html.component({
  name: "JumpToDate",
  props: Schema.Struct({
    date: Schema.optional(CalendarDate),
    now: Schema.NullOr(UtcDateTime),
    timeZone: Schema.String,
    locale: Schema.String,
  }),
  model: Schema.NullOr(month),
  message: Message,
  events: Events,
  restore: false,
}).make({
  init: () => null,
  update: {
    RequestedOpen: ({ model, props }) => props.date?.slice(0, 7) ?? model,
    RequestedClose: () => null,
    RequestedMonth: ({ model }, { month }) => (model === null ? model : month),
    PickedDate: ($, { date }) =>
      $.model === null ? $.model : $.set(null).emit(Events.PickedDate({ date })),
  },
  view: (h, month) => {
    const { date, now, timeZone, locale } = h.props;

    const ready = date !== undefined && now !== null;

    const days =
      ready &&
      h.div.class("calendar-jump-month").children(
        MiniMonth(h, {
          props: {
            month: month ?? date.slice(0, 7),
            selectedDay: date,
            now,
            zone: timeZone,
            locale,
          },
          layout: "embedded",
          headingLevel: 3,
          autoFocusSelectedDay: true,
          onEmit: {
            PressedDay: ({ day }) => Message.PickedDate({ date: day }),
            RequestedMonth: Message.RequestedMonth,
          },
        }),
      );

    return Dialog(h, {
      open: month !== null,
      title: "Jump to date",
      trigger: (part) =>
        Button(h, {
          iconOnly: true,
          icon: calendarIcon,
          label: "Jump to date",
          disabled: !ready,
          keepFocusWhenDisabled: true,
          part,
        }),
      onOpen: Message.RequestedOpen(),
      onClose: Message.RequestedClose(),
      children: [days],
      actions: (close) => [Button(h, { label: "Cancel", part: close })],
    });
  },
});
