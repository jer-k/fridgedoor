/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import { Component, Mount, View } from "effect/ui";
import { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Button } from "../../../src/components/ui/button.ts";
import { Card } from "../../../src/components/ui/card.ts";
import { Stack } from "../../../src/components/ui/stack.ts";
import { StackExample, stackExamples } from "./stack.cases.ts";

class Meter extends Context.Service<Meter, { readonly height: number }>()("test/Meter") {}

const Measure = Mount.make("Measure", {}, (_node: HTMLDivElement) =>
  Effect.as(Meter, Component.noop),
);

const Box = Html.ref("Box", "div");

const closedApi = <M>(h: Html.H<M>) => {
  // @ts-expect-error: there is no class option.
  Stack(h, { children: [], class: "wide" });

  // @ts-expect-error: there is no className option.
  Stack(h, { children: [], className: "wide" });

  // @ts-expect-error: there is no style option.
  Stack(h, { children: [], style: { inlineSize: "100%" } });

  // @ts-expect-error: a finished element takes no classes.
  Stack(h, { children: [] }).class("wide");

  // @ts-expect-error: a finished element takes no styles.
  Stack(h, { children: [] }).style({ inlineSize: "100%" });

  // @ts-expect-error: gaps are names, never numbers.
  Stack(h, { children: [], gap: 3 });
};

/** Never runs: `pnpm typecheck` checks what these lines infer. */
const inferred = <M>(h: Html.H<M>, submitted: M) => {
  const list = Stack(h, { element: h.ul, children: [h.li.key("milk").children("Milk")] });

  const form = Stack(h, {
    element: h.form.key("add").on("submit", submitted, { preventDefault: true }),
    children: [h.input.value("")],
  });

  const section = Stack(h, {
    element: h.section.attr("aria-labelledby", "list-title"),
    children: [h.h2.id("list-title").children("Groceries"), list, form],
  });

  const plain: View.Element<M> = Stack(h, { children: [Stack(h, { children: [section] })] });

  const measured = Stack(h, {
    children: [
      Stack(h, {
        children: [Stack(h, { element: h.div.ref(Box).onMount(Measure()), children: [] })],
      }),
    ],
  });

  const required: View.Element<M, Meter> = measured;
  // @ts-expect-error: a mount's service is kept through nested pieces.
  const without: View.Element<M> = measured;

  const inline: View.Element<M> = Stack(h, {
    children: [
      Button(h, { label: "Save", onPress: submitted }),
      Card(h, { children: [Stack(h, { children: [Button(h, { label: "Add" })] })] }),
    ],
  });

  return [plain, required, without, inline];
};

const wrongMessage = (h: Html.H<{ readonly _tag: "Saved" }>, other: { readonly _tag: "Sent" }) =>
  // @ts-expect-error: the element's messages are the view's.
  Stack(h, { element: h.form.on("submit", other), children: [] });

/** A helper that passes children through keeps their services in `R`. */
const wrapped = <M, R>(h: Html.H<M>, children: ReadonlyArray<View.Input<M, R>>) => {
  const stack: View.Element<M, R> = Stack(h, { children });

  return stack;
};

const notViews = <M>(h: Html.H<M>) =>
  // @ts-expect-error: a child is a view or text.
  Stack(h, { children: [{ label: "Milk" }] });

const errand = HtmlLocator.role("form", { name: "New errand" });

describe("Stack", () => {
  it("keeps its API closed, and infers messages and services", () => {
    expect([closedApi, inferred, wrongMessage, wrapped, notViews]).toHaveLength(5);
  });

  it.effect("draws a div unless told otherwise", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StackExample, stackExamples.plain.props);

      scene.expect(Locator.tag("ul")).toHaveCount(0).expect(Locator.tag("li")).toHaveCount(0);
    }),
  );

  it.effect("says a ul is still a list and keeps its name", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StackExample, stackExamples.list.props);

      scene
        .expect(HtmlLocator.role("list", { name: "Errands" }))
        .toHaveAttribute("role", "list")
        .expect(HtmlLocator.role("listitem"))
        .toHaveCount(3);
    }),
  );

  it.effect("keeps the handlers of its element", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StackExample, stackExamples.form.props);

      scene.submit(errand).expect(HtmlLocator.role("status")).toHaveText("Saved: 1");
    }),
  );

  it.effect("keeps the attributes of its element", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(StackExample, stackExamples.section.props);

      scene.expect(HtmlLocator.role("region", { name: "Saturday errands" })).toExist();
    }),
  );
});
