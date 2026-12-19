import { Effect, Schema } from "effect";
import { Command, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { PullToRefresh } from "../src/pull-to-refresh.ts";

const pantry = [
  "Oats",
  "Apples",
  "Lentils",
  "Rice",
  "Pasta",
  "Tomatoes",
  "Chickpeas",
  "Crackers",
  "Peanut butter",
  "Flour",
  "Olive oil",
  "Tea",
];

const Message = UiSchema.TaggedEnum({
  RequestedRefresh: { reason: Schema.Literals(["pull", "button"]) },
  FinishedRefresh: {},
  ClickedSetAside: {},
});

const RefreshPantry = Command.make("RefreshPantry", {}, () =>
  Effect.as(Effect.sleep(700), Message.FinishedRefresh()),
);

/** A pantry with a local, simulated refresh and an independent action inside the scroll area. */
export const PullToRefreshExample = Html.component({
  name: "PullToRefreshExample",
  props: Schema.Struct({
    threshold: Schema.Int.check(Schema.isBetween({ minimum: 48, maximum: 160 })),
    shortList: Schema.Boolean,
    manualCompletion: Schema.Boolean,
  }),
  model: Schema.Struct({
    refreshing: Schema.Boolean,
    completed: Schema.Int,
    setAside: Schema.Boolean,
    reason: Schema.NullOr(Schema.Literals(["pull", "button"])),
  }),
  message: Message,
}).make({
  init: () => ({ refreshing: false, completed: 0, setAside: false, reason: null }),
  update: {
    RequestedRefresh: ($, { reason }) => {
      if ($.model.refreshing) return $.model;
      const pending = $.evolve({ refreshing: true, reason });

      return $.props.manualCompletion ? pending : pending.run(RefreshPantry.make());
    },
    FinishedRefresh: ($) =>
      $.evolve({ refreshing: false, completed: (completed) => completed + 1 }),
    ClickedSetAside: ($) => $.evolve({ setAside: (setAside) => !setAside }),
  },
  view: (h, model) =>
    PullToRefresh(h, {
      props: {
        label: "Pantry inventory",
        refreshing: model.refreshing,
        threshold: h.props.threshold,
      },
      onEmit: { RequestedRefresh: Message.RequestedRefresh },
      view: (pullToRefresh) =>
        pullToRefresh
          .root(h.section)
          .style({ maxInlineSize: "26rem", marginInline: "auto", padding: "0.5rem" })
          .children(
            h.h2("Pantry"),
            pullToRefresh
              .refresh(h.button)
              .style({
                minInlineSize: "max(44px, var(--fd-pull-to-refresh-target, 44px))",
                minBlockSize: "max(44px, var(--fd-pull-to-refresh-target, 44px))",
              })
              .children("Refresh pantry"),
            h.props.manualCompletion
              ? h.button
                  .style({ minBlockSize: "44px", minInlineSize: "44px" })
                  .disabled(!model.refreshing)
                  .on("click", Message.FinishedRefresh())
                  .children("Finish refresh")
              : undefined,
            pullToRefresh
              .viewport(h.div)
              .class("pantry-example")
              .style({
                blockSize: "19rem",
                paddingInline: "0.75rem",
                "--pantry-hold": `${h.props.threshold / 2}px`,
                overflow: "auto",
              })
              .children(
                pullToRefresh
                  .indicator(h.div)
                  .children(pullToRefresh.refreshing ? "Refreshing…" : "Pull to refresh"),
                h.ul.style({ paddingInlineStart: "1.25rem" }).children(
                  (h.props.shortList ? pantry.slice(0, 2) : pantry).map((item, index) =>
                    h.li
                      .key(item)
                      .style({ minBlockSize: "3rem", overflowWrap: "anywhere" })
                      .children(
                        h.span(index === 0 ? `${item} · ${2 + model.completed} bags` : item),
                        index === 0
                          ? h.button
                              .style({ minBlockSize: "44px", marginInlineStart: "0.5rem" })
                              .attr("aria-pressed", model.setAside ? "true" : "false")
                              .on("click", Message.ClickedSetAside())
                              .children("Set aside oats")
                          : undefined,
                      ),
                  ),
                ),
              ),
            pullToRefresh
              .announcer(h.p)
              .children(
                model.refreshing
                  ? "Refreshing pantry…"
                  : model.completed === 0
                    ? ""
                    : `Pantry updated (${model.completed}).`,
              ),
            h.props.manualCompletion && model.reason !== null
              ? h.p(`Refresh requested by ${model.reason}.`)
              : undefined,
          ),
    }),
});

export const PullToRefreshCases = Case.make(PullToRefreshExample, {
  pantry: { props: { threshold: 96, shortList: false, manualCompletion: false } },
  short: { props: { threshold: 64, shortList: true, manualCompletion: false } },
  manual: { props: { threshold: 96, shortList: false, manualCompletion: true } },
});
