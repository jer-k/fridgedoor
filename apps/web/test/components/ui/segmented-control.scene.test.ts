/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { Html } from "effect/ui/html";
import { SegmentedControl } from "../../../src/components/ui/segmented-control.ts";
import {
  segmentedControlExamples,
  SegmentedControlExample,
  SegmentedControlShowcase,
} from "./segmented-control.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

const closedApi = <M>(h: Html.H<M>, pick: (view: "day" | "week") => M) => {
  const base = {
    key: "view",
    label: "Calendar view",
    onSelect: pick,
    options: [
      { value: "day", label: "Day" },
      { value: "week", label: "Week" },
    ],
  } as const;

  SegmentedControl(h, { ...base, value: "week" });
  SegmentedControl(h, {
    key: "view",
    label: "Calendar view",
    value: "day",
    options: [{ value: "day", label: "Day" }],
    onSelect: (view) => {
      const only: "day" = view;

      return pick(only);
    },
  });
  // @ts-expect-error: the value must be one of the options.
  SegmentedControl(h, { ...base, value: "year" });
  SegmentedControl(h, {
    ...base,
    value: "day",
    // @ts-expect-error: onSelect takes the options' values.
    onSelect: (view: "month") => pick("day") ?? view,
  });
  // @ts-expect-error: there is no class option.
  SegmentedControl(h, { ...base, value: "day", class: "wide" });
  // @ts-expect-error: there is no className option.
  SegmentedControl(h, { ...base, value: "day", className: "wide" });
  // @ts-expect-error: there is no style option.
  SegmentedControl(h, { ...base, value: "day", style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no size option.
  SegmentedControl(h, { ...base, value: "day", size: "large" });
  // @ts-expect-error: a finished element takes no classes.
  SegmentedControl(h, { ...base, value: "day" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  SegmentedControl(h, { ...base, value: "day" }).style({ inlineSize: "100%" });
};

describe("SegmentedControl", () => {
  it("keeps its API closed and its values typed", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a named radio group with one Tab stop", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        SegmentedControlExample,
        segmentedControlExamples.three.props,
      );

      scene
        .expect(HtmlLocator.role("radiogroup", { name: "Calendar view" }))
        .toExist()
        .expect(radio("Week"))
        .toHaveAttributes({ "aria-checked": "true", tabindex: "0" })
        .expect(radio("Day"))
        .toHaveAttributes({ "aria-checked": "false", tabindex: "-1" });
    }),
  );

  it.effect("disables one option natively", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        SegmentedControlExample,
        segmentedControlExamples.disabled.props,
      );

      scene
        .expect(radio("Month"))
        .toBeDisabled()
        .expect(radio("Week"))
        .toHaveAttribute("aria-checked", "true");
    }),
  );

  it.effect("draws every showcase group", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(SegmentedControlShowcase, {});

      scene.expect(HtmlLocator.role("radiogroup")).toHaveCount(10);
    }),
  );
});
