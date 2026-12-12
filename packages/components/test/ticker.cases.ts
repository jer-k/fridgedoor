import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Ticker, TickerProps } from "../src/ticker.ts";

const TickerExampleMessage = UiSchema.TaggedEnum({
  ClickedIncrease: {},
  ClickedDecrease: {},
});

const TickerExample = Html.component({
  name: "TickerExample",
  props: Schema.Struct({ ...TickerProps.fields, label: Schema.String, step: Schema.Finite }),
  model: Schema.Struct({ offset: Schema.Finite }),
  message: TickerExampleMessage,
}).make({
  init: () => ({ offset: 0 }),
  update: {
    ClickedIncrease: ($) => $.evolve({ offset: $.model.offset + $.props.step }),
    ClickedDecrease: ($) => $.evolve({ offset: $.model.offset - $.props.step }),
  },
  view: (h, { offset }) => {
    const { label, step: _, ...props } = h.props;
    const buttonStyle = { minHeight: "44px", paddingInline: "16px" };

    return h.section
      .attr("aria-label", label)
      .style({ padding: "24px" })
      .children(
        h.h2(label),
        Ticker(h, {
          props: { ...props, value: props.value + offset },
          view: (ticker) => ticker.root(h.p).children(ticker.value(h.span)),
        }),
        h.div
          .style({ display: "flex", gap: "8px", flexWrap: "wrap" })
          .children(
            h.button
              .style(buttonStyle)
              .on("click", TickerExampleMessage.ClickedDecrease())
              .children("Decrease"),
            h.button
              .style(buttonStyle)
              .on("click", TickerExampleMessage.ClickedIncrease())
              .children("Increase"),
          ),
      );
  },
});

export const TickerCases = Case.make(TickerExample, {
  inventory: {
    props: {
      label: "Items in stock",
      value: 1000,
      step: 250,
      locale: "en-US",
      durationMs: 800,
      easing: "linear",
      direction: "both",
      announce: true,
    },
  },
  balance: {
    props: {
      label: "Balance",
      value: 1234.5,
      step: 125.25,
      locale: "de-DE",
      format: { style: "currency", currency: "EUR" },
      durationMs: 600,
      easing: "ease-out",
      direction: "both",
    },
  },
});
