import type { Component } from "@effect/ui";
import { UiSchema } from "@effect/ui";
import { Html } from "@effect/ui/html";
import { Case } from "@effect/ui/testing";
import { Schema } from "effect";
import { Pager, PagerProps } from "./pager.ts";

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" });

const timeFormat = new Intl.DateTimeFormat("en-US", { timeStyle: "short", timeZone: "UTC" });

const epoch = Date.UTC(2026, 10, 2);

const dateLabel = (index: number) => dateFormat.format(epoch + index * 86_400_000);

const hours = Array.from({ length: 24 }, (_, hour) => timeFormat.format(epoch + hour * 3_600_000));

/** Workbench copy and defaults shared by the Pager tests. */
export const dayProps: PagerProps = {
  index: 0,
  label: "Day calendar",
  roleDescription: "pager",
  keyboard: true,
};

/** Consumer-rendered example using the native controls and polite live region. */
export function PagerMarkup<M>(
  h: Html.Tags<M>,
  pager: Component.Headless.Parts<typeof Pager>,
  orientation: "horizontal" | "vertical" = "horizontal",
) {
  return pager
    .root(h.section)
    .style({ maxWidth: "720px", padding: "16px" })
    .children(
      h.div
        .style({ display: "flex", gap: "12px", marginBottom: "12px" })
        .children(
          pager
            .previous(h.button)
            .style({ minHeight: "48px", paddingInline: "16px" })
            .children("Previous day"),
          pager
            .next(h.button)
            .style({ minHeight: "48px", paddingInline: "16px" })
            .children("Next day"),
        ),
      pager
        .viewport(h.div)
        .attrs({ role: "group", "aria-label": "Calendar pages" })
        .style({ height: "min(56vh, 520px)", border: "1px solid currentColor" })
        .children(
          pager.track(h.div).children(
            pager.pages.map(({ index, page }) =>
              page(h.article.key(String(index)))
                .style({
                  display: "grid",
                  gridTemplateRows: "auto minmax(0, 1fr)",
                  background: "Canvas",
                  color: "CanvasText",
                  userSelect: "none",
                })
                .children(
                  h.h2
                    .style({
                      margin: "0",
                      padding: "20px 16px",
                      fontSize: "clamp(24px, 4vw, 40px)",
                    })
                    .children(dateLabel(index)),
                  h.div
                    .attrs({ role: "region", "aria-label": "Daily schedule" })
                    .style({
                      overflowY: orientation === "horizontal" ? "auto" : "clip",
                      touchAction: orientation === "horizontal" ? "pan-y pinch-zoom" : undefined,
                    })
                    .children(
                      h.ol.style({ listStyle: "none", padding: "0 16px", margin: "0" }).children(
                        hours.map((label) =>
                          h.li
                            .key(label)
                            .style({
                              minHeight: "52px",
                              borderBlockStart: "1px solid currentColor",
                              paddingBlock: "8px",
                            })
                            .children(label),
                        ),
                      ),
                    ),
                ),
            ),
          ),
        ),
      pager
        .announcer(h.div)
        .style({
          position: "absolute",
          clipPath: "inset(50%)",
          width: "1px",
          height: "1px",
          overflow: "hidden",
        })
        .children(pager.announcedIndex === null ? "" : dateLabel(pager.announcedIndex)),
    );
}

const ExampleMessage = UiSchema.TaggedEnum({ RequestedDay: { index: Schema.Int } });

const PagerExample = Html.component({
  name: "PagerExample",
  props: PagerProps,
  model: Schema.Struct({ index: Schema.Int }),
  message: ExampleMessage,
}).make({
  init: ({ props }) => ({ index: props.index }),
  update: { RequestedDay: ($, { index }) => $.evolve({ index }) },
  view: (h, model) =>
    Pager(h, {
      props: { ...h.props, index: model.index },
      onEmit: { RequestedPage: ({ index }) => ExampleMessage.RequestedDay({ index }) },
      view: (pager) => PagerMarkup(h, pager, h.props.orientation),
    }),
});

/** Pager inputs registered with the web workbench. */
export const PagerCases = Case.make(PagerExample, {
  unbounded: { props: dayProps },
  bounded: { props: { ...dayProps, min: 0, max: 4 } },
  vertical: { props: { ...dayProps, orientation: "vertical" } },
  rtl: { props: { ...dayProps, direction: "rtl" } },
  mouse: { props: { ...dayProps, mouse: true } },
});
