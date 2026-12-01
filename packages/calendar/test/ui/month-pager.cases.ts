import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Pager } from "@fridgedoor/carousel/pager";
import { Schema } from "effect";
import { shiftMonth } from "../../src/ui/month-dates.ts";
import { householdMonth, MonthMarkup } from "./month.cases.ts";
import { MonthGrid } from "../../src/ui/month.ts";

const PagerMessage = UiSchema.TaggedEnum({
  RequestedPage: { index: Schema.Int },
});

const MonthPagerExample = Html.component({
  name: "MonthPagerExample",
  model: Schema.Struct({ index: Schema.Int }),
  message: PagerMessage,
}).make({
  init: () => ({ index: 0 }),
  update: {
    RequestedPage: ($, { index }) => $.evolve({ index }),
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
        onEmit: { RequestedPage: ({ index }) => PagerMessage.RequestedPage({ index }) },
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
                    const month = shiftMonth(`${householdMonth.month}-01`, index).slice(0, 7);

                    return page(h.article.key(month)).children(
                      MonthGrid(h, {
                        key: month,
                        props: { ...householdMonth, month },
                        view: (monthGrid) => MonthMarkup(h, monthGrid),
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
