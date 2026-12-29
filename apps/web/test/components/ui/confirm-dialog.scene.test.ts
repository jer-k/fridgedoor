/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { ConfirmDialog } from "../../../src/components/ui/confirm-dialog.ts";
import { ConfirmDialogExample, confirmDialogExamples } from "./confirm-dialog.cases.ts";

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, message: M, hinted: View.Element<M, Hints>) => {
  const options = {
    open: false,
    title: "Delete this recipe?",
    message: "It leaves the recipe box.",
    onCancel: message,
  };

  const confirm = { label: "Delete recipe", onPress: message };

  // @ts-expect-error: there is no class option.
  ConfirmDialog(h, { ...options, confirm, class: "wide" });
  // @ts-expect-error: there is no className option.
  ConfirmDialog(h, { ...options, confirm, className: "wide" });
  // @ts-expect-error: there is no style option.
  ConfirmDialog(h, { ...options, confirm, style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  ConfirmDialog(h, { ...options, confirm }).class("wide");
  // @ts-expect-error: there is no free content.
  ConfirmDialog(h, { ...options, confirm, children: [] });
  // @ts-expect-error: there is no third button.
  ConfirmDialog(h, { ...options, confirm, actions: () => [] });
  // @ts-expect-error: there is no quiet or secondary action.
  ConfirmDialog(h, { ...options, confirm: { ...confirm, tone: "quiet" } });
  // @ts-expect-error: the message is required.
  ConfirmDialog(h, { open: false, title: "Delete?", onCancel: message, confirm });
  // @ts-expect-error: a trigger needs onOpen.
  ConfirmDialog(h, { ...options, confirm, trigger: (part) => Button(h, { label: "Ask", part }) });

  const fromTrigger = ConfirmDialog(h, {
    ...options,
    confirm,
    onOpen: message,
    trigger: () => hinted,
  });

  const required: View.Node<M, Hints> = fromTrigger;
  // @ts-expect-error: the trigger's service requirement is kept.
  const free: View.Node<M> = fromTrigger;

  return [required, free];
};

const button = (name: string) => HtmlLocator.role("button", { name });

const dialog = HtmlLocator.role("alertdialog");

describe("ConfirmDialog", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws nothing of a closed question but its button", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ConfirmDialogExample, confirmDialogExamples.delete.props);

      scene
        .expect(dialog)
        .toBeAbsent()
        .expect(Locator.text("Cancel"))
        .toBeAbsent()
        .expect(button("Delete recipe"))
        .toExist();
    }),
  );

  it.effect("starts the gallery from empty args with every question closed", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ConfirmDialogExample, {});

      scene
        .expect(dialog)
        .toBeAbsent()
        .expect(button("Delete recipe"))
        .toExist()
        .expect(button("Start a new week"))
        .toExist()
        .expect(button("Clear checked items"))
        .toExist()
        .expect(HtmlLocator.role("status"))
        .toHaveText("Confirmed: 0, cancelled: 0");
    }),
  );
});
