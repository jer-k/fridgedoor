import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DirectionProvider } from "effect/ui/kit";
import { Case } from "effect/ui/testing";
import { CalendarPager } from "../../src/components/calendar-pager.ts";
import { Button } from "../../src/components/ui/button.ts";
import { IconButton } from "../../src/components/ui/icon-button.ts";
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

const props = Schema.Struct({
  direction: Schema.Literals(["ltr", "rtl"]),
  acceptRequests: Schema.Boolean,
  nativeScroller: Schema.Boolean,
});

const Message = UiSchema.TaggedEnum({
  RequestedPeriod: { index: Schema.Int },
  PressedPeriodControl: { index: Schema.Int },
  ToggledEventDetails: { index: Schema.Int },
});

/** Calendar periods owned by the demo, with navigation independent of the pager. */
const CalendarPagerExample = Html.component({
  name: "CalendarPagerExample",
  props,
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
          .style({ maxInlineSize: "42rem", marginInline: "auto", padding: "1rem" })
          .children(
            h.div
              .style({ display: "flex", gap: "var(--fd-orchard-gap)", marginBlockEnd: "1rem" })
              .children(
                IconButton(h, {
                  label: "Previous month",
                  icon: direction === "rtl" ? chevronRight : chevronLeft,
                  disabled: index === 0,
                  onPress: Message.PressedPeriodControl({ index: index - 1 }),
                }),
                IconButton(h, {
                  label: "Next month",
                  icon: direction === "rtl" ? chevronLeft : chevronRight,
                  disabled: index === max,
                  onPress: Message.PressedPeriodControl({ index: index + 1 }),
                }),
              ),
            CalendarPager(h, {
              key: "months",
              index,
              min: 0,
              max,
              label: "Household calendar",
              periodLabel: periods[index]?.label ?? "",
              onRequestPeriod: (index) => Message.RequestedPeriod({ index }),
              renderPeriod: (index) => {
                const period = periods[index];

                if (period === undefined) return null;

                return h.div
                  .style({
                    padding: "1rem",
                    minBlockSize: "16rem",
                    background: "var(--fd-orchard-surface)",
                  })
                  .children(
                    h.h2
                      .style({ fontFamily: "var(--fd-orchard-heading-font)" })
                      .children(period.label),
                    Button(h, {
                      label: period.event,
                      expanded: opened === index,
                      onPress: Message.ToggledEventDetails({ index }),
                    }),
                    opened === index ? h.p("Household event") : null,
                    h.props.nativeScroller
                      ? h.div
                          .attrs({
                            role: "region",
                            "aria-label": "Schedule",
                            tabindex: "0",
                            "data-swipe-ignore": "",
                          })
                          .style({
                            overflow: "auto",
                            touchAction: "auto",
                            blockSize: "8rem",
                            marginBlockStart: "1rem",
                          })
                          .children(
                            h.ol
                              .style({ minInlineSize: "52rem", lineHeight: "2.5" })
                              .children(
                                h.li("8:00 am · Breakfast"),
                                h.li("9:30 am · Walk"),
                                h.li("12:00 pm · Lunch"),
                                h.li("3:30 pm · Groceries"),
                                h.li("6:00 pm · Dinner"),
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

/** Parent-controlled periods, direction, and the native scrolling opt-out. */
export const CalendarPagerCases = Case.make(CalendarPagerExample, {
  months: { props: months },
  rtl: { props: { ...months, direction: "rtl" } },
  "native-scroller": { props: { ...months, nativeScroller: true } },
  "held-period": { props: { ...months, acceptRequests: false } },
} as const);
