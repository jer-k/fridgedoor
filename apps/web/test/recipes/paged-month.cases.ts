import { Command, Renderer, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Pager } from "@fridgedoor/components/pager";
import { Predicate, Schema } from "effect";
import { monthAtPage, pageOfMonth } from "@fridgedoor/calendar/paging";
import { sampleItems, zone } from "./calendar-fixtures.ts";
import { MonthGrid } from "@fridgedoor/calendar/ui/month";

const PagerMessage = UiSchema.TaggedEnum({
  Paged: { index: Schema.Int },
  PagedFromGrid: { month: Schema.String, day: Schema.String },
});

const ActiveMonthDay = Renderer.ref<HTMLButtonElement>("ActiveMonthDay");

const anchor = "2026-11";

const MonthPagerExample = Html.component({
  name: "MonthPagerExample",
  model: Schema.Struct({ index: Schema.Int }),
  message: PagerMessage,
}).make({
  init: () => ({ index: 0 }),
  update: {
    Paged: ($, { index }) => $.evolve({ index }),
    PagedFromGrid: ($, { month, day }) => {
      const index = pageOfMonth(anchor, month);

      return index < -1 || index > 1
        ? $.model
        : $.evolve({ index }).run(
            HtmlCommand.Focus.make({ ref: ActiveMonthDay.at(day) }).pipe(Command.asNoop),
          );
    },
  },
  view: (h, model) =>
    h.main(
      Pager(h, {
        props: {
          index: model.index,
          min: -1,
          max: 1,
          label: "Month calendar",
          roleDescription: "pager",
          mouse: true,
        },
        onEmit: { RequestedPage: ({ index }) => PagerMessage.Paged({ index }) },
        view: (pager) =>
          pager.root(h.section).children(
            h.div
              .style({ display: "flex", gap: "8px", marginBlockEnd: "8px" })
              .children(
                pager.previous(h.button).style({ minHeight: "44px" }).children("Previous month"),
                pager.next(h.button).style({ minHeight: "44px" }).children("Next month"),
              ),
            pager
              .viewport(h.div)
              .attrs({ role: "group", "aria-label": "Calendar months" })
              .children(
                pager.track(h.div).children(
                  pager.pages.map(({ index, page }) => {
                    const month = monthAtPage(anchor, index);

                    return page(h.article.key(month)).children(
                      MonthGrid(h, {
                        key: month,
                        props: {
                          month,
                          zone,
                          locale: "en-US",
                          now: "2026-11-02T18:15:00Z",
                          occurrences: sampleItems,
                        },
                        onEmit: (event) =>
                          Predicate.isTagged(event, "RequestedMonth")
                            ? PagerMessage.PagedFromGrid(event)
                            : undefined,
                        view: (grid) =>
                          grid.root(h.div).children(
                            grid
                              .header(h.div)
                              .children(
                                grid.weekdays.map(({ label, weekdayHeader }) =>
                                  weekdayHeader(h.div.key(label)).children(label),
                                ),
                              ),
                            grid.weeks.map(({ key, weekRow, days }) =>
                              weekRow(h.div.key(key)).children(
                                days.map(({ day, label, dayCell, dayNumber, events, overflow }) =>
                                  dayCell(h.div.key(day)).children(
                                    dayNumber(
                                      index === model.index
                                        ? h.button.ref(ActiveMonthDay.at(day))
                                        : h.button,
                                    ).children(label),
                                    events.map(({ key, event, title }) =>
                                      event(h.button.key(key)).children(title),
                                    ),
                                    overflow?.trigger(h.button).children(overflow.label),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      }),
                    );
                  }),
                ),
              ),
          ),
      }),
    ),
});

/** Previous, current and next MonthGrid pages composed through Pager. */
export const MonthPagerCases = Case.make(MonthPagerExample, {
  swipe: {},
});
