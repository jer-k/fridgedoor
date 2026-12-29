/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected or dropped */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { ButtonElement } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { TrackMenuRoot } from "../../../src/components/ui/menu.ts";
import { Button } from "../../../src/components/ui/button.ts";
import { ellipsis } from "../../../src/components/ui/icons/ellipsis.ts";
import { buttonIconOnlyExamples, ButtonIconOnlyExample } from "./button-icon-only.ts";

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
    Button(h, {
      iconOnly: true,
      label: "More",
      icon: ellipsis,
      part: (element) =>
        element
          .class("sneaky")
          .attr("data-part", "trigger")
          .forward((node) => node.class("sneakier")),
    }),
});

const StatedMessage = UiSchema.TaggedEnum({ PressedButton: {} });

const Stated = Html.component({
  name: "Stated",
  props: Schema.Struct({
    pending: Schema.optional(Schema.Boolean),
    disabled: Schema.optional(Schema.Boolean),
    keepFocusWhenDisabled: Schema.optional(Schema.Boolean),
  }),
  model: Schema.Struct({}),
  message: StatedMessage,
}).make({
  init: () => ({}),
  update: { PressedButton: ($) => $.model },
  view: (h) =>
    Button(h, {
      iconOnly: true,
      ...h.props,
      label: "More",
      icon: ellipsis,
      expanded: true,
      controls: "details",
      opensDialog: true,
      onPress: StatedMessage.PressedButton(),
    }),
});

const closedApi = <M>(
  h: Html.H<M>,
  message: M,
  withHints: (element: ButtonElement<M>) => ButtonElement<M, Hints>,
) => {
  const base = { label: "More", icon: ellipsis };

  // @ts-expect-error: the accessible name is required.
  Button(h, { iconOnly: true, icon: ellipsis });
  // @ts-expect-error: the icon is required.
  Button(h, { iconOnly: true, label: "More" });
  // @ts-expect-error: there is no class option.
  Button(h, { iconOnly: true, ...base, class: "wide" });
  // @ts-expect-error: there is no className option.
  Button(h, { iconOnly: true, ...base, className: "wide" });
  // @ts-expect-error: there is no style option.
  Button(h, { iconOnly: true, ...base, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no size option.
  Button(h, { iconOnly: true, ...base, size: 2 });
  // @ts-expect-error: a finished element takes no classes.
  Button(h, { iconOnly: true, ...base }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Button(h, { iconOnly: true, ...base }).style({ inlineSize: "100%" });
  // @ts-expect-error: the part handles the press.
  Button(h, { iconOnly: true, ...base, part: (element) => element, onPress: message });
  // @ts-expect-error: a part has no pending state.
  Button(h, { iconOnly: true, ...base, part: (element) => element, pending: true });
  Button(h, {
    iconOnly: true,
    ...base,
    part: (element) => element,
    disabled: true,
    keepFocusWhenDisabled: true,
  });
  // @ts-expect-error: parts own their expansion state.
  Button(h, { iconOnly: true, ...base, part: withHints, expanded: false });
  // @ts-expect-error: parts own their controlled element.
  Button(h, { iconOnly: true, ...base, part: withHints, controls: "details" });
  // @ts-expect-error: a kit trigger says what it opens itself.
  Button(h, { iconOnly: true, ...base, part: withHints, opensDialog: true });

  const hinted = Button(h, { iconOnly: true, ...base, part: withHints });
  const required: View.Element<M, Hints> = hinted;
  // @ts-expect-error: the part's service requirement is kept.
  const free: View.Element<M> = hinted;

  return [required, free];
};

describe("Icon-only Button", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is named by its label, hides the icon and sends its press", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.secondary.props,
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
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.disabled.props,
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
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.focusableDisabled.props,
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

  it.effect("keeps a disabled kit trigger focusable when asked to, and opens nothing", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.lockedTrigger.props,
      );

      scene
        .expectMount(TrackMenuRoot({}))
        .expect(button("List options"))
        .toHaveAttributes({
          disabled: false,
          "aria-disabled": "true",
          "aria-haspopup": "dialog",
          "aria-expanded": "false",
        })
        .click(button("List options"))
        .expectIgnored();
    }),
  );

  it.effect("leaves a disabled kit trigger natively disabled unless asked", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.nativeTrigger.props,
      );

      scene
        .expectMount(TrackMenuRoot({}))
        .expect(button("List options"))
        .toBeDisabled()
        .expect(button("List options"))
        .toHaveAttributes({ "aria-disabled": false, "aria-haspopup": "dialog" });
    }),
  );

  it.effect("swaps the icon for a spinner while pending, and sends no press", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.pending.props,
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

  it.effect("says whether its section is open, and controls it only while it is", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.disclosure.props,
      );

      scene
        .expect(button("Recipe details"))
        .toHaveAttributes({ "aria-expanded": "false", "aria-controls": false })
        .click(button("Recipe details"))
        .expect(button("Recipe details"))
        .toHaveAttributes({ "aria-expanded": "true", "aria-controls": /details/ })
        .click(button("Recipe details"))
        .expect(button("Recipe details"))
        .toHaveAttributes({ "aria-expanded": "false", "aria-controls": false });
    }),
  );

  it.effect("keeps what it says while pending or disabled but focusable", () =>
    Effect.gen(function* () {
      const states = [{ pending: true }, { disabled: true, keepFocusWhenDisabled: true }];

      for (const state of states) {
        const scene = yield* HtmlScene.make(Stated, state);

        scene
          .expect(button("More"))
          .toHaveAttributes({
            "aria-disabled": "true",
            "aria-expanded": "true",
            "aria-controls": "details",
            "aria-haspopup": "dialog",
          })
          .click(button("More"))
          .expectIgnored();
      }
    }),
  );

  it.effect("says nothing about opening unless asked to", () =>
    Effect.gen(function* () {
      const plain = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.secondary.props,
      );

      plain.expect(button("More")).toHaveAttributes({
        "aria-expanded": false,
        "aria-controls": false,
        "aria-haspopup": false,
      });

      const opening = yield* HtmlScene.make(
        ButtonIconOnlyExample,
        buttonIconOnlyExamples.opensDialog.props,
      );

      opening
        .expect(button("Rename"))
        .toHaveAttributes({ "aria-haspopup": "dialog", "aria-expanded": false });
    }),
  );

  it.effect("keeps a part's attributes and replaces its classes", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Sneaky, {});

      scene
        .expect(button("More"))
        .toHaveAttribute("data-part", "trigger")
        .expect(button("More"))
        .toHaveAttribute("data-icon-only", "")
        .expect(button("More"))
        .toHaveAttribute("class", /^(?!.*sneak)/);
    }),
  );
});
