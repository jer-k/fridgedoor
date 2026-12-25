/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import type { Html } from "effect/ui/html";
import { Chips, MultiChips } from "../../../src/components/ui/chips.ts";
import type { FieldGroupControl } from "../../../src/components/ui/field.ts";
import { calendar } from "../../../src/components/ui/icons/calendar.ts";
import { chipsExamples, ChipsExample } from "./chips.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

const box = (name: string) => HtmlLocator.role("checkbox", { name });

const status = HtmlLocator.role("status");

const closedApi = <M>(h: Html.H<M>, field: FieldGroupControl, message: M) => {
  const options = [
    { value: "mon", label: "Mon" },
    { value: "tue", label: "Tue" },
  ] as const;

  const one = { value: "mon", options, onSelect: () => message } as const;
  const many = { values: ["mon"], options, onChange: () => message } as const;

  Chips(h, { ...one, field });
  Chips(h, { ...one, label: "Day", key: "day" });
  MultiChips(h, { ...many, field });
  MultiChips(h, { ...many, label: "Days", key: "days" });
  Chips(h, {
    ...one,
    field,
    onSelect: (value) => {
      const only: "mon" | "tue" = value;

      return only === "mon" ? message : undefined;
    },
  });
  // @ts-expect-error: the value must be one of the options.
  Chips(h, { ...one, field, value: "sun" });
  // @ts-expect-error: every value must be one of the options.
  MultiChips(h, { ...many, field, values: ["sun"] });
  // @ts-expect-error: a field or a label is needed.
  Chips(h, one);
  // @ts-expect-error: a field or a label is needed.
  MultiChips(h, many);
  // @ts-expect-error: not both a field and a label.
  Chips(h, { ...one, field, label: "Day", key: "day" });
  // @ts-expect-error: not both a field and a label.
  MultiChips(h, { ...many, field, label: "Days", key: "days" });
  // @ts-expect-error: a label needs a key.
  Chips(h, { ...one, label: "Day" });
  Chips(h, {
    ...one,
    field,
    // @ts-expect-error: an avatar and an icon can't both be given.
    options: [{ value: "mon", label: "Mon", icon: calendar, avatar: { name: "Kit" } }],
  });
  Chips(h, {
    ...one,
    field,
    // @ts-expect-error: a dot and an avatar can't both be given.
    options: [{ value: "mon", label: "Mon", dot: "red", avatar: { name: "Kit" } }],
  });
  Chips(h, {
    ...one,
    field,
    // @ts-expect-error: a dot and an icon can't both be given.
    options: [{ value: "mon", label: "Mon", dot: "red", icon: calendar }],
  });
  // @ts-expect-error: there is no class option.
  Chips(h, { ...one, field, class: "wide" });
  // @ts-expect-error: there is no class option.
  MultiChips(h, { ...many, field, class: "wide" });
  // @ts-expect-error: there is no className option.
  Chips(h, { ...one, field, className: "wide" });
  // @ts-expect-error: there is no style option.
  MultiChips(h, { ...many, field, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no size option.
  Chips(h, { ...one, field, size: "large" });
};

const make = (name: keyof typeof chipsExamples) =>
  HtmlScene.make(ChipsExample, chipsExamples[name].props);

describe("Chips", () => {
  it("keeps its API closed and its values typed", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a named radio group with one Tab stop", () =>
    Effect.gen(function* () {
      const scene = yield* make("parts");

      scene
        .expect(HtmlLocator.role("radiogroup", { name: "Part of the day" }))
        .toExist()
        .expect(radio("Morning"))
        .toHaveAttributes({ "aria-checked": "true", tabindex: "0" })
        .expect(radio("Evening"))
        .toHaveAttributes({ "aria-checked": "false", tabindex: "-1" });
    }),
  );

  it.effect("names chips by their accessible label and filters by its own label", () =>
    Effect.gen(function* () {
      const emoji = yield* make("emoji");
      const filter = yield* make("filter");

      emoji.expect(radio("Walk the dog")).toHaveAttribute("aria-checked", "true");
      filter.expect(HtmlLocator.role("radiogroup", { name: "Whose chores" })).toExist();
    }),
  );

  it.effect("is a named group of checkboxes", () =>
    Effect.gen(function* () {
      const scene = yield* make("weekdays");

      scene
        .expect(HtmlLocator.role("group", { name: "Repeats on" }))
        .toExist()
        .expect(box("Monday"))
        .toHaveAttribute("aria-checked", "true")
        .expect(box("Tuesday"))
        .toHaveAttribute("aria-checked", "false");
    }),
  );

  it.effect("draws a person's dot as decoration that leaves the name alone", () =>
    Effect.gen(function* () {
      const scene = yield* make("dots");

      scene
        .expect(box("Jules"))
        .toExist()
        .expect(Locator.className("fd-ui-chip-dot"))
        .toHaveCount(3)
        .expect(
          Locator.and(Locator.className("fd-ui-chip-dot"), Locator.attr("aria-hidden", "true")),
        )
        .toHaveCount(3);
    }),
  );

  it.effect("sends nothing from a disabled chip", () =>
    Effect.gen(function* () {
      const one = yield* make("oneDisabled");
      const all = yield* make("allDisabled");

      one.expect(radio("Sam")).toBeDisabled();
      all
        .expect(box("Kit"))
        .toBeDisabled()
        .expect(box("Grandma Jo"))
        .toBeDisabled()
        .expect(status)
        .toHaveText("Picked: Kit, Sam. Picks: 0");
    }),
  );

  it.effect("marks an invalid set and keeps the Field's error on each chip", () =>
    Effect.gen(function* () {
      const scene = yield* make("invalid");

      scene
        .expect(HtmlLocator.role("alert"))
        .toExist()
        .expect(box("Monday"))
        .toHaveAttribute("aria-invalid", "true");
    }),
  );
});
