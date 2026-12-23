/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Popover, TrackPopoverRoot } from "../../../src/components/ui/popover.ts";
import { PopoverExample, popoverExamples } from "./popover.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(
  h: Html.H<M>,
  message: M,
  hinted: View.Element<M, Hints>,
  child: View.Element<M, Hints>,
) => {
  const options = {
    id: "who",
    open: false,
    onOpen: message,
    onClose: message,
    title: "Who’s shown",
    trigger: (part: Parameters<typeof Button<M, string>>[1]["part"] & {}) =>
      Button(h, { label: "Who’s shown", part }),
    children: [],
  };

  // @ts-expect-error: there is no class option.
  Popover(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  Popover(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  Popover(h, { ...options, style: { inlineSize: "100%" } });
  // @ts-expect-error: there is no other alignment.
  Popover(h, { ...options, align: "center" });
  // @ts-expect-error: the side is not chosen.
  Popover(h, { ...options, side: "top" });
  // @ts-expect-error: there is no modal mode.
  Popover(h, { ...options, modal: true });
  // @ts-expect-error: there is no hover opening.
  Popover(h, { ...options, openOnHover: true });
  // @ts-expect-error: there is no arrow.
  Popover(h, { ...options, arrow: true });
  // @ts-expect-error: there is no footer.
  Popover(h, { ...options, actions: () => [] });
  // @ts-expect-error: a finished node takes no classes.
  Popover(h, options).class("wide");

  const fromTrigger = Popover(h, { ...options, trigger: () => hinted });
  const fromChildren = Popover(h, { ...options, children: [child] });
  const required: View.Node<M, Hints> = fromTrigger;
  // @ts-expect-error: the trigger's service requirement is kept.
  const free: View.Node<M> = fromTrigger;
  // @ts-expect-error: the children's service requirement is kept.
  const freeChildren: View.Node<M> = fromChildren;

  return [required, free, freeChildren];
};

const button = (name: string) => HtmlLocator.role("button", { name });

describe("Popover", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("starts closed, with a button that says it opens a dialog", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(PopoverExample, popoverExamples.people.props);

      scene
        .expectMount(TrackPopoverRoot({}))
        .expect(button("Who’s shown"))
        .toHaveAttributes({ "aria-haspopup": "dialog", "aria-expanded": "false" });
    }),
  );
});
