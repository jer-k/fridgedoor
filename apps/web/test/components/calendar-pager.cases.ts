import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DirectionProvider } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { CalendarPager } from "../../src/components/calendar-pager.ts";
import { Button } from "../../src/components/ui/button.ts";
import { Row } from "../../src/components/ui/row.ts";
import { Heading } from "../../src/components/ui/heading.ts";
import { chevronLeft } from "../../src/components/ui/icons/chevron-left.ts";
import { chevronRight } from "../../src/components/ui/icons/chevron-right.ts";

const periods = [
  { label: "October 2026", event: "Orchard walk" },
  { label: "November 2026", event: "Family lunch" },
  { label: "December 2026", event: "Winter fair" },
  { label: "January 2027", event: "Music lesson" },
  { label: "February 2027", event: "Library visit" },
];

const max = periods.length - 1;

export const calendarPagerExampleProps = Schema.Struct({
  direction: Schema.Literals(["ltr", "rtl"]),
  acceptRequests: Schema.Boolean,
  nativeScroller: Schema.Boolean,
  galleryTitle: Schema.optional(Schema.String),
});

const Message = UiSchema.TaggedEnum({
  RequestedPeriod: { index: Schema.Int },
  PressedPeriodControl: { index: Schema.Int },
  ToggledEventDetails: { index: Schema.Int },
});

export const CalendarPagerExample = Html.component({
  name: "CalendarPagerExample",
  props: calendarPagerExampleProps,
  model: Schema.Struct({ index: Schema.Int, opened: Schema.NullOr(Schema.Int) }),
  message: Message,
}).make({
  init: () => ({ index: 2, opened: null }),
  update: {
    RequestedPeriod: ($, { index }) => ($.props.acceptRequests ? $.evolve({ index }) : $.model),
    PressedPeriodControl: ($, { index }) => $.evolve({ index }),
    ToggledEventDetails: ($, { index }) =>
      $.evolve({ opened: $.model.opened === index ? null : index }),
  },
  view: (h, { index, opened }) =>
    DirectionProvider(h, {
      props: { direction: h.props.direction },
      view: ({ direction }) =>
        h.div
          .attr("dir", direction)
          .class("mx-auto grid box-border w-full min-inline-0 max-w-168 grid-cols-1 gap-3")
          .children(
            Row(h, {
              justify: "between",
              children: [
                h.props.galleryTitle === undefined
                  ? null
                  : Heading(h, { level: 2, children: [h.props.galleryTitle] }),
                Row(h, {
                  children: [
                    Button(h, {
                      iconOnly: true,
                      label: "Previous month",
                      icon: direction === "rtl" ? chevronRight : chevronLeft,
                      disabled: index === 0,
                      onPress: Message.PressedPeriodControl({ index: index - 1 }),
                    }),
                    Button(h, {
                      iconOnly: true,
                      label: "Next month",
                      icon: direction === "rtl" ? chevronLeft : chevronRight,
                      disabled: index === max,
                      onPress: Message.PressedPeriodControl({ index: index + 1 }),
                    }),
                  ],
                }),
              ],
            }),
            CalendarPager(h, {
              key: "months",
              index,
              min: 0,
              max,
              label: h.props.galleryTitle ?? "Household calendar",
              periodLabel: periods[index]?.label ?? "",
              onRequestPeriod: (index) => Message.RequestedPeriod({ index }),
              renderPeriod: (index) => {
                const period = periods[index];

                if (period === undefined) return null;

                return h.div.class("grid grid-cols-1 content-start gap-3 bg-surface p-4").children(
                  Heading(h, {
                    level: h.props.galleryTitle === undefined ? 2 : 3,
                    size: "heading",
                    children: [period.label],
                  }),
                  h.div.children(
                    Button(h, {
                      label: period.event,
                      expanded: opened === index,
                      onPress: Message.ToggledEventDetails({ index }),
                    }),
                  ),
                  opened === index
                    ? h.p.class("m-0 text-body text-muted").children("Household event")
                    : null,
                  h.props.nativeScroller
                    ? h.div
                        .attrs({
                          role: "region",
                          "aria-label": "Schedule",
                          tabindex: "0",
                          "data-swipe-ignore": "",
                        })
                        .class("block-[8rem] min-inline-0 touch-auto overflow-auto")
                        .children(
                          h.ol
                            .class("m-0 min-inline-[52rem] list-none p-0 leading-[2.5]")
                            .children(
                              h.li.class("bg-surface text-ink").children("8:00 am · Breakfast"),
                              h.li.class("bg-surface text-ink").children("9:30 am · Walk"),
                              h.li.class("bg-surface text-ink").children("12:00 pm · Lunch"),
                              h.li.class("bg-surface text-ink").children("3:30 pm · Groceries"),
                              h.li.class("bg-surface text-ink").children("6:00 pm · Dinner"),
                            ),
                        )
                    : null,
                );
              },
            }),
          ),
    }),
});

const months = { direction: "ltr", acceptRequests: true, nativeScroller: false } as const;

export const CalendarPagerCases = Case.make(CalendarPagerExample, {
  months: { props: months },
  rtl: { props: { ...months, direction: "rtl" } },
  "native-scroller": { props: { ...months, nativeScroller: true } },
  "held-period": { props: { ...months, acceptRequests: false } },
} as const);
