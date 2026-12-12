import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import type { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Pager } from "../src/pager.ts";
import { SwipeActions, SwipeActionsProps } from "../src/swipe-actions.ts";

const ExampleMessage = UiSchema.TaggedEnum({
  RequestedOpenChange: { open: Schema.Boolean },
  ClickedAction: { action: Schema.Literals(["Pinned", "Snoozed"]) },
});

type ExampleMessage = typeof ExampleMessage.Type;

const ExampleProps = Schema.Struct({
  revealWidth: SwipeActionsProps.fields.revealWidth,
  direction: SwipeActionsProps.fields.direction,
  mouse: SwipeActionsProps.fields.mouse,
  initiallyOpen: Schema.Boolean,
  ignorePinSwipe: Schema.optional(Schema.Boolean),
  scrollable: Schema.optional(Schema.Boolean),
});

const actionSize = { minInlineSize: "70px", minBlockSize: "44px" };

const row = (
  h: Html.Tags<ExampleMessage>,
  swipeActions: Component.Headless.Parts<typeof SwipeActions>,
  ignorePinSwipe: boolean | undefined,
) =>
  swipeActions
    .root(h.section)
    .attr("aria-label", "Herb reminder")
    .style({ padding: "4px", border: "1px solid currentColor" })
    .children(
      swipeActions.toggle(h.button).style(actionSize).children("Row actions"),
      swipeActions
        .viewport(h.div)
        .attrs({ role: "group", "aria-label": "Reminder row" })
        .children(
          swipeActions
            .content(h.div)
            .style({
              minBlockSize: "108px",
              paddingInline: "12px",
              display: "grid",
              alignItems: "center",
            })
            .children("Water the herbs"),
          swipeActions.actions(h.div).children(
            h.button
              .attr("type", "button")
              .attr("data-swipe-ignore", ignorePinSwipe ? "" : undefined)
              .style(actionSize)
              .on("click", ExampleMessage.ClickedAction({ action: "Pinned" }))
              .children("Pin"),
            h.button
              .attr("type", "button")
              .style(actionSize)
              .on("click", ExampleMessage.ClickedAction({ action: "Snoozed" }))
              .children("Snooze"),
          ),
        ),
    );

const SwipeActionsExample = Html.component({
  name: "SwipeActionsExample",
  props: ExampleProps,
  model: Schema.Struct({
    open: Schema.Boolean,
    status: Schema.NullOr(Schema.String),
  }),
  message: ExampleMessage,
}).make({
  init: ({ props }) => ({ open: props.initiallyOpen, status: null }),
  update: {
    RequestedOpenChange: ($, { open }) => $.evolve({ open }),
    ClickedAction: ($, { action }) => $.evolve({ open: false, status: action }),
  },
  view: (h, model) =>
    h.div
      .attrs({
        role: h.props.scrollable ? "region" : undefined,
        "aria-label": h.props.scrollable ? "Reminders" : undefined,
        dir: h.props.direction,
      })
      .style({
        inlineSize: "min(100%, 480px)",
        maxBlockSize: h.props.scrollable ? "240px" : undefined,
        overflowY: h.props.scrollable ? "auto" : undefined,
        margin: "12px auto",
      })
      .children(
        SwipeActions(h, {
          props: {
            open: model.open,
            revealWidth: h.props.revealWidth,
            mouse: h.props.mouse,
          },
          onEmit: {
            RequestedOpenChange: ({ open }) => ExampleMessage.RequestedOpenChange({ open }),
          },
          view: (swipeActions) => row(h, swipeActions, h.props.ignorePinSwipe),
        }),
        h.p.attr("role", "status").children(model.status ?? ""),
        h.props.scrollable && h.p.style({ marginBlockStart: "360px" }).children("Feed the cat"),
      ),
});

const props = { revealWidth: 152, initiallyOpen: false };

/** One reminder with synthetic actions, used by component tests and Storybook. */
export const SwipeActionsCases = Case.make(SwipeActionsExample, {
  closed: { props },
  open: { props: { ...props, initiallyOpen: true } },
  "open-rtl": { props: { ...props, initiallyOpen: true, direction: "rtl" } },
  "ignored-action": { props: { ...props, initiallyOpen: true, ignorePinSwipe: true } },
  rtl: { props: { ...props, direction: "rtl", mouse: true } },
  scrollable: { props: { ...props, scrollable: true } },
});

const PagedMessage = UiSchema.TaggedEnum({ RequestedPage: { index: Schema.Int } });

const PagedSwipeActionsExample = Html.component({
  name: "PagedSwipeActionsExample",
  model: Schema.Struct({ index: Schema.Int }),
  message: PagedMessage,
}).make({
  init: () => ({ index: 0 }),
  update: { RequestedPage: ($, { index }) => $.evolve({ index }) },
  view: (h, { index }) =>
    Pager(h, {
      props: {
        index,
        min: 0,
        max: 1,
        orientation: "vertical",
        label: "Reminder pages",
        roleDescription: "pager",
        mouse: true,
      },
      onEmit: { RequestedPage: ({ index }) => PagedMessage.RequestedPage({ index }) },
      view: (pager) =>
        pager
          .root(h.section)
          .style({ inlineSize: "min(100%, 480px)", margin: "24px auto" })
          .children(
            pager
              .viewport(h.div)
              .style({ blockSize: "176px" })
              .children(
                pager
                  .track(h.div)
                  .children(
                    pager.pages.map(({ index, page }) =>
                      page(h.div.key(String(index))).children(
                        index === 0
                          ? SwipeActionsExample(h, { props: { ...props, mouse: true } })
                          : h.h2("Tomorrow's reminders"),
                      ),
                    ),
                  ),
              ),
          ),
    }),
});

/** A swipe row nested in the first page of a vertical Pager. */
export const PagedSwipeActionsCases = Case.make(PagedSwipeActionsExample, {
  vertical: { props: {} },
});
