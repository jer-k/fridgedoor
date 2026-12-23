/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Dialog } from "../../../src/components/ui/dialog.ts";
import { DialogExample, dialogExamples } from "./dialog.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, message: M, hinted: View.Element<M, Hints>) => {
  const options = { open: false, title: "Add dinner", onClose: message, children: [] };
  const actions = () => [];

  // @ts-expect-error: there is no class option.
  Dialog(h, { ...options, actions, class: "wide" });
  // @ts-expect-error: there is no className option.
  Dialog(h, { ...options, actions, className: "wide" });
  // @ts-expect-error: there is no style option.
  Dialog(h, { ...options, actions, style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Dialog(h, { ...options, actions }).class("wide");
  // @ts-expect-error: actions are required, so there is a visible way out.
  Dialog(h, options);
  // @ts-expect-error: a trigger needs onOpen.
  Dialog(h, { ...options, actions, trigger: (part) => Button(h, { label: "Add", part }) });

  const fromChildren = Dialog(h, { ...options, actions, children: [hinted] });
  const fromActions = Dialog(h, { ...options, actions: () => [hinted] });
  const required: ReadonlyArray<View.Node<M, Hints>> = [fromChildren, fromActions];
  // @ts-expect-error: a child's service requirement is kept.
  const free: View.Node<M> = fromChildren;

  return [required, free];
};

describe("Dialog", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws nothing of a closed dialog but its button", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(DialogExample, dialogExamples.short.props);

      scene
        .expect(HtmlLocator.role("dialog"))
        .toBeAbsent()
        .expect(Locator.text("Cancel"))
        .toBeAbsent();
    }),
  );
});
