/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import type { ButtonElement } from "effect/ui/kit";
import { LinkButton } from "../../../src/components/ui/link-button.ts";
import { linkButtonExamples, LinkButtonExample } from "./link-button.cases.ts";

const link = (name: string) => HtmlLocator.role("link", { name });

const closedApi = <M>(h: Html.H<M>, message: M) => {
  const to = { label: "Open", href: "#there" } as const;

  // @ts-expect-error: a link needs somewhere to go.
  LinkButton(h, { label: "Open" });
  // @ts-expect-error: a link destroys nothing.
  LinkButton(h, { ...to, variant: "danger" });
  // @ts-expect-error: the router handles the press.
  LinkButton(h, { ...to, onPress: message });
  // @ts-expect-error: a link that can't be followed is not drawn.
  LinkButton(h, { ...to, disabled: true });
  // @ts-expect-error: there is no pending state.
  LinkButton(h, { ...to, pending: true });
  // @ts-expect-error: it takes no kit part.
  LinkButton(h, { ...to, part: (element: ButtonElement<M>) => element });
  // @ts-expect-error: it marks no current page.
  LinkButton(h, { ...to, current: true });
  // @ts-expect-error: there is no class option.
  LinkButton(h, { ...to, class: "wide" });
  // @ts-expect-error: there is no className option.
  LinkButton(h, { ...to, className: "wide" });
  // @ts-expect-error: there is no style option.
  LinkButton(h, { ...to, style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  LinkButton(h, to).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  LinkButton(h, to).style({ inlineSize: "100%" });
  // @ts-expect-error: the accessible name must contain the visible label.
  LinkButton(h, { ...to, accessibleLabel: "Show Tacos" });
};

describe("LinkButton", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("is a link with its destination and no new-tab attributes", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(LinkButtonExample, linkButtonExamples.secondary.props);

      scene.expect(link("Open tasks")).toHaveAttributes({
        href: "#library-link-button",
        draggable: "false",
        target: false,
        rel: false,
        "aria-label": false,
      });
    }),
  );

  it.effect("uses the longer accessible name of a repeated link", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(LinkButtonExample, linkButtonExamples.repeated.props);

      scene.expect(link("Open Tacos")).toHaveText("Open");
    }),
  );

  it.effect("opens a new tab and says so after the label", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(LinkButtonExample, linkButtonExamples.newTab.props);

      scene
        .expect(link("Weather data, opens in a new tab"))
        .toHaveAttributes({ target: "_blank", rel: "noopener noreferrer" })
        .expect(link("Weather data, opens in a new tab"))
        .toHaveText("Weather data");
    }),
  );

  it.effect("keeps a longer name when it also opens a new tab", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(LinkButtonExample, {
        ...linkButtonExamples.repeated.props,
        newTab: true,
      });

      scene.expect(link("Open Tacos, opens in a new tab")).toExist();
    }),
  );
});
