/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { Html } from "effect/ui/html";
import type { FieldControl, FieldGroupControl } from "../../../src/components/ui/field.ts";
import { RadioCards } from "../../../src/components/ui/radio-cards.ts";
import { radioCardsExamples, RadioCardsExample, RadioCardsShowcase } from "./radio-cards.cases.ts";

const radio = (name: string) => HtmlLocator.role("radio", { name });

const group = (name: string) => HtmlLocator.role("radiogroup", { name });

const closedApi = <M>(
  h: Html.H<M>,
  field: FieldGroupControl,
  single: FieldControl,
  pick: (who: "anyone" | "everyone") => M,
) => {
  const base = {
    field,
    onSelect: pick,
    options: [
      { value: "anyone", label: "Anyone" },
      { value: "everyone", label: "Everyone" },
    ],
  } as const;

  RadioCards(h, { ...base, value: "anyone" });
  RadioCards(h, { ...base, value: null });
  // @ts-expect-error: the value must be one of the options.
  RadioCards(h, { ...base, value: "turns" });
  RadioCards(h, {
    ...base,
    value: null,
    // @ts-expect-error: onSelect takes the options' values.
    onSelect: (who: "turns") => pick("anyone") ?? who,
  });
  // @ts-expect-error: the field is required.
  RadioCards(h, { value: null, options: base.options, onSelect: pick });
  // @ts-expect-error: the field must be a group.
  RadioCards(h, { ...base, value: null, field: single });
  // @ts-expect-error: the Field draws the label.
  RadioCards(h, { ...base, value: null, label: "Who" });
  // @ts-expect-error: the Field disables the set.
  RadioCards(h, { ...base, value: null, disabled: true });
  // @ts-expect-error: there is no class option.
  RadioCards(h, { ...base, value: null, class: "wide" });
  // @ts-expect-error: there is no className option.
  RadioCards(h, { ...base, value: null, className: "wide" });
  // @ts-expect-error: there is no style option.
  RadioCards(h, { ...base, value: null, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no size option.
  RadioCards(h, { ...base, value: null, size: "large" });
  // @ts-expect-error: there is no columns option.
  RadioCards(h, { ...base, value: null, columns: 2 });
  // @ts-expect-error: there is no orientation option.
  RadioCards(h, { ...base, value: null, orientation: "horizontal" });
};

describe("RadioCards", () => {
  it("keeps its API closed and its values typed", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named by the Field, with each radio named and described", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(RadioCardsExample, radioCardsExamples.three.props);

      scene
        .expect(group("Who completes it"))
        .toExist()
        .expect(radio("Anyone"))
        .toHaveAttributes({ "aria-checked": "true", tabindex: "0" })
        .expect(radio("Anyone"))
        .toHaveAttribute("aria-describedby", /^\S+-detail-anyone$/)
        .expect(radio("Take turns"))
        .toHaveAttributes({ "aria-checked": "false", tabindex: "-1" })
        .expect(radio("Take turns"))
        .toHaveAttribute("aria-describedby", /^\S+-detail-turns$/);
    }),
  );

  it.effect("keeps the Field's hint and error beside the detail", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(RadioCardsExample, {
        ...radioCardsExamples.invalid.props,
        hint: "Pick one",
      });

      scene
        .expect(radio("Everyone"))
        .toHaveAttribute("aria-describedby", /^\S+-detail-everyone \S+description \S+error$/)
        .expect(group("Who completes it"))
        .toHaveAttribute("aria-invalid", "true");
    }),
  );

  it.effect("has a Tab stop when nothing is picked", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(RadioCardsExample, radioCardsExamples.unpicked.props);

      scene
        .expect(radio("Anyone"))
        .toHaveAttributes({ "aria-checked": "false", tabindex: "0" })
        .expect(radio("Everyone"))
        .toHaveAttribute("tabindex", "-1");
    }),
  );

  it.effect("disables one choice, or all of them", () =>
    Effect.gen(function* () {
      const one = yield* HtmlScene.make(RadioCardsExample, radioCardsExamples.oneDisabled.props);

      one.expect(radio("Take turns")).toBeDisabled().expect(radio("Everyone")).toBeDisabled(false);

      const all = yield* HtmlScene.make(RadioCardsExample, radioCardsExamples.disabled.props);

      all.expect(radio("Anyone")).toBeDisabled().expect(radio("Everyone")).toBeDisabled();
    }),
  );

  it.effect("draws every showcase group", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(RadioCardsShowcase, {});

      scene.expect(HtmlLocator.role("radiogroup")).toHaveCount(15);
    }),
  );
});
