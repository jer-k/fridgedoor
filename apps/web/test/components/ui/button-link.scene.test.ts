/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { ButtonElement } from "effect/ui/kit";
import { Button } from "../../../src/components/ui/button.ts";
import { buttonExamples, ButtonExample } from "./button.cases.ts";

const link = (name: string) => HtmlLocator.role("link", { name });

const closedApi = <M>(h: Html.H<M>, message: M) => {
  const to = { label: "Open", href: "#there" } as const;

  // @ts-expect-error: a new-tab option needs a destination.
  Button(h, { label: "Open", newTab: true });
  // @ts-expect-error: a link destroys nothing.
  Button(h, { ...to, variant: "danger" });
  // @ts-expect-error: the router handles the press.
  Button(h, { ...to, onPress: message });
  // @ts-expect-error: a link that can't be followed is not drawn.
  Button(h, { ...to, disabled: true });
  // @ts-expect-error: there is no pending state.
  Button(h, { ...to, pending: true });
  // @ts-expect-error: it takes no kit part.
  Button(h, { ...to, part: (element: ButtonElement<M>) => element });
  // @ts-expect-error: an anchor has no form action.
  Button(h, { ...to, type: "submit" });
  // @ts-expect-error: an anchor cannot be a disclosure.
  Button(h, { ...to, expanded: true });
  // @ts-expect-error: an anchor is always enabled.
  Button(h, { ...to, keepFocusWhenDisabled: true });
  Button(h, { ...to, ref: Html.ref("Link", "a") });
  // @ts-expect-error: an anchor ref must point to an anchor.
  Button(h, { ...to, ref: Html.ref("Action", "button") });
  // @ts-expect-error: a button ref must point to a button.
  Button(h, { label: "Save", ref: Html.ref("Link", "a") });
  // @ts-expect-error: it marks no current page.
  Button(h, { ...to, current: true });
  // @ts-expect-error: there is no class option.
  Button(h, { ...to, class: "wide" });
  // @ts-expect-error: there is no className option.
  Button(h, { ...to, className: "wide" });
  // @ts-expect-error: there is no style option.
  Button(h, { ...to, style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Button(h, to).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Button(h, to).style({ inlineSize: "100%" });
  // @ts-expect-error: the accessible name must contain the visible label.
  Button(h, { ...to, accessibleLabel: "Show Tacos" });
};

describe("Button with href", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a link with its destination and no new-tab attributes", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, buttonExamples.link.props);

      scene.expect(link("Open tasks")).toHaveAttributes({
        href: "#button-tasks",
        draggable: "false",
        target: false,
        rel: false,
        "aria-label": false,
      });
    }),
  );

  it.effect("uses the longer accessible name of a repeated link", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, buttonExamples.linkRepeated.props);

      scene.expect(link("Open Tacos")).toHaveText("Open");
    }),
  );

  it.effect("opens a new tab and says so after the label", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, buttonExamples.linkNewTab.props);

      scene
        .expect(link("Weather data, opens in a new tab"))
        .toHaveAttributes({ target: "_blank", rel: "noopener noreferrer" })
        .expect(link("Weather data, opens in a new tab"))
        .toHaveText("Weather data");
    }),
  );

  it.effect("keeps a longer name when it also opens a new tab", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ButtonExample, {
        ...buttonExamples.linkRepeated.props,
        newTab: true,
      });

      scene.expect(link("Open Tacos, opens in a new tab")).toExist();
    }),
  );
});
