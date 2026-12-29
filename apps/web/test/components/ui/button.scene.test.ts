/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected or dropped */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect, Schema } from "effect";
import { UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { ButtonElement } from "effect/ui/kit";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { buttonExamples, ButtonExample, ButtonShowcase } from "./button.cases.ts";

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
      label: "Save",
      part: (element) => element.class("sneaky").forward((node) => node.class("sneakier")),
    }),
});

const closedApi = <M>(
  h: Html.H<M>,
  message: M,
  withHints: (element: ButtonElement<M>) => ButtonElement<M, Hints>,
) => {
  // @ts-expect-error: there is no class option.
  Button(h, { label: "Save", class: "wide" });
  // @ts-expect-error: there is no className option.
  Button(h, { label: "Save", className: "wide" });
  // @ts-expect-error: there is no style option.
  Button(h, { label: "Save", style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Button(h, { label: "Save" }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Button(h, { label: "Save" }).style({ inlineSize: "100%" });
  // @ts-expect-error: the part handles the press.
  Button(h, { label: "Save", part: (element) => element, onPress: message });
  // @ts-expect-error: a part has no pending state.
  Button(h, { label: "Save", part: (element) => element, pending: true });
  // @ts-expect-error: a part's button never submits a form.
  Button(h, { label: "Save", part: (element) => element, type: "submit" });
  // @ts-expect-error: parts own their expansion state.
  Button(h, { label: "Save", part: withHints, expanded: false });
  // @ts-expect-error: parts own their controlled element.
  Button(h, { label: "Save", part: withHints, controls: "details" });
  Button(h, { label: "Save", part: withHints, opensDialog: true });
  // @ts-expect-error: the accessible name must contain the visible label.
  Button(h, { label: "Edit", accessibleLabel: "Change Tacos" });

  const hinted = Button(h, { label: "Save", part: withHints });
  const required: View.Element<M, Hints> = hinted;
  // @ts-expect-error: the part's service requirement is kept.
  const free: View.Element<M> = hinted;

  return [required, free];
};

const disclosureMessages = UiSchema.TaggedEnum({ Toggled: {} });

const Disclosure = Html.component({
  name: "Disclosure",
  model: Schema.Struct({ open: Schema.Boolean }),
  message: disclosureMessages,
}).make({
  init: () => ({ open: false }),
  update: { Toggled: ($) => $.evolve({ open: !$.model.open }) },
  view: (h, { open }) =>
    h.div.children(
      Button(h, {
        label: "Details",
        expanded: open,
        controls: open ? "details" : undefined,
        onPress: disclosureMessages.Toggled(),
      }),
      open && h.div.id("details").children("More details"),
    ),
});

describe("Button", () => {
  it.effect("reports expansion and references only the mounted panel", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Disclosure, {});
      const target = button("Details");
      scene
        .expect(target)
        .toHaveAttributes({ "aria-expanded": "false", "aria-controls": false })
        .click(target)
        .expect(target)
        .toHaveAttributes({ "aria-expanded": "true", "aria-controls": "details" })
        .click(target)
        .expect(target)
        .toHaveAttributes({ "aria-expanded": "false", "aria-controls": false });
    }),
  );

  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a plain button that sends its press message", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonShowcase, {});

      scene
        .expect(button("Add dinner"))
        .toHaveAttributes({
          type: "button",
          "aria-label": false,
          "aria-busy": false,
          "aria-expanded": false,
          "aria-controls": false,
        })
        .click(button("Add dinner"))
        .expect(status)
        .toHaveText("Presses: 1");
    }),
  );

  it.effect("uses the longer accessible name of a repeated button", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, buttonExamples.repeated.props);

      scene.expect(button("Edit Tacos")).toHaveText("Edit");
    }),
  );

  it.effect("says it opens a dialog only when asked to", () =>
    Effect.gen(function* () {
      const opening = yield* HtmlScene.make(ButtonExample, buttonExamples.opensDialog.props);

      opening
        .expect(button("Rename"))
        .toHaveAttributes({ "aria-haspopup": "dialog", "aria-expanded": false });

      const plain = yield* HtmlScene.make(ButtonExample, buttonExamples.secondary.props);

      plain.expect(button("Save")).toHaveAttribute("aria-haspopup", false);
    }),
  );

  it.effect("uses native disabled state and the disabled appearance by default", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, buttonExamples.disabled.props);

      scene
        .expect(button("Save"))
        .toHaveAttributes({ "aria-disabled": false, disabled: "", "aria-busy": false })
        .expect(button("Save"))
        .toHaveAttribute("class", /opacity-50/)
        .expect(status)
        .toHaveText("Presses: 0");
    }),
  );

  it.effect("stays focusable and named while pending, and sends no press", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, buttonExamples.pending.props);

      scene
        .expect(button("Save dinner"))
        .toHaveAttributes({ "aria-busy": "true", "aria-disabled": "true", disabled: false })
        .expect(button("Save dinner"))
        .toHaveAttribute("class", /^(?!.*opacity-50)/)
        .expect(Locator.tag("svg"))
        .toExist()
        .click(button("Save dinner"))
        .expectIgnored()
        .expect(status)
        .toHaveText("Presses: 0");
    }),
  );

  it.effect("start-aligns a label only beside an icon", () =>
    Effect.gen(function* () {
      const plain = yield* HtmlScene.make(ButtonExample, buttonExamples.secondary.props);
      const withIcons = yield* HtmlScene.make(ButtonExample, buttonExamples.icons.props);
      const iconLink = yield* HtmlScene.make(ButtonExample, buttonExamples.linkNewTab.props);

      const startAligned = Locator.className("text-start");

      plain.expect(startAligned).toHaveCount(0);
      withIcons.expect(startAligned).toHaveText("Add dinner");
      iconLink.expect(startAligned).toHaveText("Weather data");
    }),
  );

  it.effect("replaces every class a part sets", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(Sneaky, {});

      scene
        .expect(button("Save"))
        .toHaveAttribute("class", /\bfd-ui-button\b/)
        .expect(button("Save"))
        .toHaveAttribute("class", /^(?!.*sneak)/);
    }),
  );
});
