/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Sheet } from "../../../src/components/ui/sheet.ts";
import { LibrarySheetExample, sheetExamples } from "./sheet.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/SheetHints") {}

const closedApi = <M>(h: Html.H<M>, message: M, hinted: View.Element<M, Hints>) => {
  const options = { open: false, title: "Timers", onClose: message, children: [] };

  // @ts-expect-error: there is no class option.
  Sheet(h, { ...options, class: "wide" });
  // @ts-expect-error: there is no className option.
  Sheet(h, { ...options, className: "wide" });
  // @ts-expect-error: there is no style option.
  Sheet(h, { ...options, style: { inlineSize: "100%" } });
  // @ts-expect-error: the edge follows the screen.
  Sheet(h, { ...options, side: "left" });
  // @ts-expect-error: there is no size option.
  Sheet(h, { ...options, size: "large" });
  // @ts-expect-error: a sheet's form sends a message, not a handler.
  Sheet(h, { ...options, onSubmit: () => message });
  // @ts-expect-error: outside presses are kept or not.
  Sheet(h, { ...options, keepOpenOnOutsidePress: "always" });
  // @ts-expect-error: a finished element takes no classes.
  Sheet(h, options).class("wide");
  // @ts-expect-error: a trigger needs onOpen.
  Sheet(h, { ...options, trigger: (part) => Button(h, { label: "Open", part }) });

  const fromChildren = Sheet(h, { ...options, children: [hinted] });
  const fromActions = Sheet(h, { ...options, actions: () => [hinted] });
  const required: ReadonlyArray<View.Node<M, Hints>> = [fromChildren, fromActions];
  // @ts-expect-error: a child's service requirement is kept.
  const free: View.Node<M> = fromChildren;

  return [required, free];
};

describe("Sheet", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws nothing of a closed sheet but its button", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(LibrarySheetExample, sheetExamples.details.props);

      scene
        .expect(HtmlLocator.role("dialog"))
        .toBeAbsent()
        .expect(Locator.text("Edit event"))
        .toBeAbsent()
        .expect(HtmlLocator.role("button", { name: "See piano lesson" }))
        .toExist();
    }),
  );
});
