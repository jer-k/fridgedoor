/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected or dropped */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { ButtonElement } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { IconButton } from "../../../src/components/ui/icon-button.ts";
import { ellipsis } from "../../../src/components/ui/icons/ellipsis.ts";
import { iconButtonExamples, LibraryIconButtonExample } from "./icon-button.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const status = HtmlLocator.role("status");

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const Sneaky = Html.component({
  name: "Sneaky",
  model: Schema.Struct({}),
  message: UiSchema.TaggedEnum({}),
}).make({
  init: () => ({}),
  update: {},
  view: (h) =>
    IconButton(h, {
      label: "More",
      icon: ellipsis,
      part: (element) =>
        element
          .class("sneaky")
          .attr("data-part", "trigger")
          .forward((node) => node.class("sneakier")),
    }),
});

const closedApi = <M>(
  h: Html.H<M>,
  message: M,
  withHints: (element: ButtonElement<M>) => ButtonElement<M, Hints>,
) => {
  const base = { label: "More", icon: ellipsis };

  // @ts-expect-error: the accessible name is required.
  IconButton(h, { icon: ellipsis });
  // @ts-expect-error: the icon is required.
  IconButton(h, { label: "More" });
  // @ts-expect-error: there is no class option.
  IconButton(h, { ...base, class: "wide" });
  // @ts-expect-error: there is no className option.
  IconButton(h, { ...base, className: "wide" });
  // @ts-expect-error: there is no style option.
  IconButton(h, { ...base, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no size option.
  IconButton(h, { ...base, size: 2 });
  // @ts-expect-error: a finished element takes no classes.
  IconButton(h, base).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  IconButton(h, base).style({ inlineSize: "100%" });
  // @ts-expect-error: the part handles the press.
  IconButton(h, { ...base, part: (element) => element, onPress: message });
  // @ts-expect-error: a part has no pending state.
  IconButton(h, { ...base, part: (element) => element, pending: true });
  // @ts-expect-error: a part decides its own focus behavior.
  IconButton(h, { ...base, part: (element) => element, keepFocusWhenDisabled: true });

  const hinted = IconButton(h, { ...base, part: withHints });
  const required: View.Element<M, Hints> = hinted;
  // @ts-expect-error: the part's service requirement is kept.
  const free: View.Element<M> = hinted;

  return [required, free];
};

describe("IconButton", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named by its label, hides the icon and sends its press", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        LibraryIconButtonExample,
        iconButtonExamples.secondary.props,
      );

      scene
        .expect(button("More"))
        .toHaveAttributes({ type: "button", "aria-busy": false })
        .expect(button("More"))
        .toHaveText("")
        .expect(Locator.tag("svg"))
        .toHaveAttribute("aria-hidden", "true")
        .click(button("More"))
        .expect(status)
        .toHaveText("Presses: 1");
    }),
  );

  it.effect("is natively disabled, with the disabled look", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        LibraryIconButtonExample,
        iconButtonExamples.disabled.props,
      );

      scene
        .expect(button("More"))
        .toBeDisabled()
        .expect(button("More"))
        .toHaveAttribute("aria-disabled", false)
        .expect(button("More"))
        .toHaveAttribute("class", /opacity-50/)
        .expect(status)
        .toHaveText("Presses: 0");
    }),
  );

  it.effect("stays focusable when asked to, and sends no press", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        LibraryIconButtonExample,
        iconButtonExamples.focusableDisabled.props,
      );

      scene
        .expect(button("More"))
        .toHaveAttributes({ disabled: false, "aria-disabled": "true" })
        .click(button("More"))
        .expectIgnored()
        .expect(status)
        .toHaveText("Presses: 0");
    }),
  );

  it.effect("swaps the icon for a spinner while pending, and sends no press", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        LibraryIconButtonExample,
        iconButtonExamples.pending.props,
      );

      scene
        .expect(button("Saving dinner"))
        .toHaveAttributes({ "aria-busy": "true", "aria-disabled": "true", disabled: false })
        .expect(Locator.tag("svg"))
        .toHaveCount(1)
        .expect(Locator.className("motion-safe:animate-spin"))
        .toExist()
        .click(button("Saving dinner"))
        .expectIgnored()
        .expect(status)
        .toHaveText("Presses: 0");
    }),
  );

  it.effect("keeps a part's attributes and replaces its classes", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Sneaky, {});

      scene
        .expect(button("More"))
        .toHaveAttribute("data-part", "trigger")
        .expect(button("More"))
        .toHaveAttribute("class", /rounded-control/)
        .expect(button("More"))
        .toHaveAttribute("class", /^(?!.*sneak)/);
    }),
  );
});
