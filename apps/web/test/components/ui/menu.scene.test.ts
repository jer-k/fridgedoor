/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Menu, TrackMenuRoot } from "../../../src/components/ui/menu.ts";
import { MenuExample, menuExamples } from "./menu.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, message: M, hinted: View.Element<M, Hints>) => {
  const options = {
    id: "chore",
    open: false,
    onOpen: message,
    onClose: message,
    trigger: (part: Parameters<typeof Button<M, string>>[1]["part"] & {}) =>
      Button(h, { label: "More", part }),
  };

  const action = { key: "edit", label: "Edit", onPress: message };
  const items = [action];

  // @ts-expect-error: there is no class option.
  Menu(h, { ...options, items, class: "wide" });
  // @ts-expect-error: there is no className option.
  Menu(h, { ...options, items, className: "wide" });
  // @ts-expect-error: there is no style option.
  Menu(h, { ...options, items, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no other alignment.
  Menu(h, { ...options, items, align: "center" });
  // @ts-expect-error: a finished node takes no classes.
  Menu(h, { ...options, items }).class("wide");
  const choices = { key: "view", title: "View", current: null, choices: [action] };

  Menu(h, { ...options, items: [choices, action] });
  // @ts-expect-error: an action takes no check of its own.
  Menu(h, { ...options, items: [{ ...action, checked: true }] });
  // @ts-expect-error: choices need a spoken name.
  Menu(h, { ...options, items: [{ key: "view", current: null, choices: [action] }] });
  // @ts-expect-error: the caller says which choice is current.
  Menu(h, { ...options, items: [{ key: "view", title: "View", choices: [action] }] });
  // @ts-expect-error: there are no submenus.
  Menu(h, { ...options, items: [{ ...action, items }] });
  // @ts-expect-error: groups do not nest.
  Menu(h, { ...options, items: [{ key: "a", title: "A", items: [{ key: "b", items }] }] });
  // @ts-expect-error: separators are not placed by hand.
  Menu(h, { ...options, items: [{ key: "line", separator: true }] });

  const node = Menu(h, { ...options, items, trigger: () => hinted });
  const required: View.Node<M, Hints> = node;
  // @ts-expect-error: the trigger's service requirement is kept.
  const free: View.Node<M> = node;

  return [required, free];
};

const button = (name: string) => HtmlLocator.role("button", { name });

describe("Menu", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("starts closed, with a button that says it opens a menu", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(MenuExample, menuExamples.plain.props);

      scene.expectMount(TrackMenuRoot({})).expect(button("More for Chore")).toHaveAttributes({
        "aria-haspopup": "menu",
        "aria-expanded": "false",
      });
    }),
  );
});
