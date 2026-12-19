import { MiniMonth, MiniMonthEvents } from "#components/mini-month";
import { UtcDateTime } from "@fridgedoor/calendar/model";
import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Dialog } from "effect/ui/kit";
import { CalendarDate } from "#domain/day-range";

const { month } = MiniMonthEvents.cases.RequestedMonth.fields;

const Message = UiSchema.TaggedEnum({
  RequestedOpen: {},
  RequestedClose: {},
  RequestedMonth: { month },
  PickedDate: { date: CalendarDate },
});

const Events = UiSchema.TaggedEnum({ PickedDate: { date: CalendarDate } });

/** Browse months from the current date and report only a day the user picks. */
export const JumpToDate = Html.component({
  name: "JumpToDate",
  props: Schema.Struct({
    date: CalendarDate,
    now: UtcDateTime,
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
    RequestedOpen: ({ props }) => props.date.slice(0, 7),
    RequestedClose: () => null,
    RequestedMonth: ({ model }, { month }) => (model === null ? model : month),
    PickedDate: ($, { date }) =>
      $.model === null ? $.model : $.set(null).emit(Events.PickedDate({ date })),
  },
  view: (h, month) => {
    const { date, now, timeZone, locale } = h.props;

    return Dialog(h, {
      props: { open: month !== null },
      onEmit: {
        RequestedOpen: () => Message.RequestedOpen(),
        RequestedClose: () => Message.RequestedClose(),
        Settled: () => undefined,
      },
      view: (dialog) =>
        h.div.class("calendar-jump").children(
          dialog
            .finalFocus(dialog.trigger(h.button.class("calendar-action")))
            .children("Jump to date"),
          dialog.portal(h.div)?.children(
            dialog.backdrop(h.div.class("calendar-backdrop")),
            dialog.viewport(h.div.class("calendar-viewport calendar-jump-viewport")).children(
              dialog.popup(h.div.class("calendar-details calendar-jump-dialog")).children(
                h.header
                  .class("calendar-jump-header")
                  .children(
                    dialog.title(h.h2).children("Jump to date"),
                    dialog.close(h.button.class("calendar-action")).children("Cancel"),
                  ),
                MiniMonth(h, {
                  props: {
                    month: month ?? date.slice(0, 7),
                    selectedDay: date,
                    now,
                    zone: timeZone,
                    locale,
                  },
                  headingLevel: 3,
                  autoFocusSelectedDay: true,
                  onEmit: {
                    PressedDay: ({ day }) => Message.PickedDate({ date: day }),
                    RequestedMonth: Message.RequestedMonth,
                  },
                }),
              ),
            ),
          ),
        ),
    });
  },
});
