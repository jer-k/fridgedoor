import { Schema } from "effect";
import { UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { HiddenText } from "../../../src/components/ui/hidden-text.ts";
import { frame, tile } from "./piece-fixtures.ts";
import { ShowcaseRow, type Showcase } from "./showcase.ts";

const Message = UiSchema.TaggedEnum({ AddedMilk: {} });

const model = Schema.Struct({ cartons: Schema.Int });

const announcement = (cartons: number) =>
  cartons === 0 ? "" : `Added milk. ${cartons} on the list.`;

const props = Schema.Struct({ label: Schema.String });

export const HiddenTextExample = Html.component({
  name: "HiddenTextExample",
  props,
  model,
  message: Message,
}).make({
  init: () => ({ cartons: 0 }),
  update: { AddedMilk: ($) => $.evolve({ cartons: $.model.cartons + 1 }) },
  view: (h, { cartons }) =>
    h.div.class("fd-piece-example").children(
      frame(
        h,
        Button(h, { label: h.props.label, onPress: Message.AddedMilk() }),
        HiddenText(h, {
          element: h.p.attr("role", "status"),
          children: [announcement(cartons)],
        }),
      ),
    ),
});

/** HiddenText props for the workbench, the story and tests. */
export const hiddenTextExamples = {
  status: { props: { label: "Add milk" } },
} as const;

/** HiddenText states as cases. */
export const HiddenTextCases = Case.make(HiddenTextExample, hiddenTextExamples);

/** Every state of HiddenText, for the library overview. */
export const HiddenTextShowcase = Html.component({
  name: "HiddenTextShowcase",
  model,
  message: Message,
}).make({
  init: () => ({ cartons: 0 }),
  update: { AddedMilk: ($) => $.evolve({ cartons: $.model.cartons + 1 }) },
  view: (h, { cartons }) =>
    h.div.class("fd-showcase").children(
      ShowcaseRow(
        h,
        "Screen readers hear it; nothing is drawn under the button",
        frame(
          h,
          Button(h, { label: "Add more milk", onPress: Message.AddedMilk() }),
          HiddenText(h, {
            element: h.p.attr("role", "status"),
            children: [announcement(cartons)],
          }),
        ),
      ),
      ShowcaseRow(
        h,
        "Read before a figure",
        tile(h, HiddenText(h, { element: h.span, children: ["Stars earned: "] }), "★ 12"),
      ),
    ),
});

/** The HiddenText showcase by itself, for browser tests and pictures. */
export const HiddenTextShowcaseCases = Case.make(HiddenTextShowcase, { all: {} });

/** HiddenText's entry in the library overview. */
export const showcase: Showcase = {
  group: "Feedback",
  name: "HiddenText",
  component: HiddenTextShowcase,
};
