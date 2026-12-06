import { Command, Renderer, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Predicate, Schema } from "effect";
import { pageOfWeek, weekAtPage } from "@fridgedoor/calendar/paging";
import { TimeGrid, TimeGridEvents } from "@fridgedoor/calendar/ui/time-grid";
import { Pager } from "@fridgedoor/components/pager";
import { sampleItems, zone, weekStart as anchor } from "./calendar-fixtures.ts";
import { WeekMarkup } from "./week-markup.ts";

const ActiveWeekTarget = Renderer.ref<HTMLButtonElement>("ActiveWeekTarget");

const activeWeekRef = (day: string, minutes?: number) =>
  ActiveWeekTarget.at(minutes === undefined ? day : `${day}/${minutes}`);

const min = pageOfWeek(anchor, "0001-01-07");

const max = pageOfWeek(anchor, "9998-12-25");

const PagerMessage = UiSchema.TaggedEnum({
  Paged: { index: Schema.Int },
  PagedFromGrid: { request: TimeGridEvents.cases.RequestedWeek },
});

const WeekPagerExample = Html.component({
  name: "WeekPagerExample",
  model: Schema.Struct({ index: Schema.Int }),
  message: PagerMessage,
}).make({
  init: () => ({ index: 0 }),
  update: {
    Paged: ($, { index }) => $.evolve({ index }),
    PagedFromGrid: ($, { request: { startDay, day, minutes } }) => {
      const index = pageOfWeek(anchor, startDay);

      return index < min || index > max
        ? $.model
        : $.evolve({ index }).run(
            HtmlCommand.Focus.make({ ref: activeWeekRef(day, minutes) }).pipe(Command.asNoop),
          );
    },
  },
  view: (h, model) =>
    Pager(h, {
      props: {
        index: model.index,
        min,
        max,
        label: "Calendar weeks",
        roleDescription: "week pager",
        mouse: true,
      },
      onEmit: { RequestedPage: ({ index }) => PagerMessage.Paged({ index }) },
      view: (pager) =>
        pager.root(h.section).children(
          h.div
            .style({ display: "flex", gap: "8px", marginBlockEnd: "8px" })
            .children(
              pager.previous(h.button).style({ minHeight: "44px" }).children("Previous week"),
              pager.next(h.button).style({ minHeight: "44px" }).children("Next week"),
            ),
          pager
            .viewport(h.div)
            .attrs({ role: "group", "aria-label": "Week pages" })
            .style({ height: "min(75dvh, 780px)" })
            .children(
              pager.track(h.div).children(
                pager.pages.map(({ index, page }) => {
                  const startDay = weekAtPage(anchor, index);

                  return page(h.article.key(String(index))).children(
                    TimeGrid(h, {
                      key: String(index),
                      props: {
                        view: "week",
                        zone,
                        locale: "en-US",
                        scrollToHour: 10,
                        startDay,
                        pageNavigation: true,
                        occurrences: sampleItems,
                        labels: { grid: `Week of ${startDay}` },
                      },
                      onEmit: (event) =>
                        Predicate.isTagged(event, "RequestedWeek")
                          ? PagerMessage.PagedFromGrid({ request: event })
                          : undefined,
                      view: (timeGrid) =>
                        WeekMarkup(
                          h,
                          timeGrid,
                          index === model.index ? { focusRef: activeWeekRef } : {},
                        ),
                    }),
                  );
                }),
              ),
            ),
          pager
            .announcer(h.p)
            .children(
              pager.announcedIndex === null
                ? ""
                : `Week of ${weekAtPage(anchor, pager.announcedIndex)}`,
            ),
        ),
    }),
});

/** Horizontal Pager whose pages contain independently scrolling time grids. */
export const WeekPagerCases = Case.make(WeekPagerExample, { "time-grid": {} });
