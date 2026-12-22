/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { List, ListRow } from "../../../src/components/ui/list-row.ts";
import { listRowExamples, ListRowExample } from "./list-row.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const status = HtmlLocator.role("status");

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

class Marks extends Context.Service<Marks, { readonly mark: string }>()("test/Marks") {}

const closedApi = <M>(
  h: Html.H<M>,
  hinted: View.Element<M, Hints>,
  marked: View.Element<M, Marks>,
) => {
  const base = { key: "a", title: "Tacos" };

  // @ts-expect-error: there is no class option.
  ListRow(h, { ...base, class: "wide" });
  // @ts-expect-error: there is no className option.
  ListRow(h, { ...base, className: "wide" });
  // @ts-expect-error: there is no style option.
  ListRow(h, { ...base, style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished row takes no classes.
  ListRow(h, base).class("wide");
  // @ts-expect-error: a list has no class option.
  List(h, { children: [], class: "wide" });
  // @ts-expect-error: a finished list takes no styles.
  List(h, { children: [] }).style({ inlineSize: "100%" });
  // @ts-expect-error: a row needs a key.
  ListRow(h, { title: "Tacos" });

  const row = ListRow(h, { ...base, leading: hinted, trailing: marked });
  const required: View.Element<M, Hints | Marks> = List(h, { children: [row] });
  // @ts-expect-error: the leading and trailing requirements are kept.
  const free: View.Element<M> = List(h, { children: [row] });
  const bare: View.Element<M> = List(h, { children: [ListRow(h, base)] });

  return [required, free, bare];
};

describe("ListRow", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("draws a named list with no buttons when rows don't open", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ListRowExample, listRowExamples.plain.props);

      scene
        .expect(HtmlLocator.role("list", { name: "plain rows" }))
        .toExist()
        .expect(Locator.tag("li"))
        .toHaveCount(3)
        .expect(Locator.tag("button"))
        .toHaveCount(0);
    }),
  );

  it.effect("names a pressable title by the title and describes it with the detail", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ListRowExample, listRowExamples.pressable.props);

      scene
        .expect(button("Set the table"))
        .toHaveAttributes({ type: "button", id: "row-table", "aria-description": "Kit · Evening" })
        .expect(button("Set the table"))
        .toHaveText("Set the table");
    }),
  );

  it.effect("sends only the message of the control that was pressed", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ListRowExample, listRowExamples.pressable.props);

      scene
        .click(button("Set the table"))
        .expect(status)
        .toHaveText("Sent: open table")
        .click(HtmlLocator.role("checkbox", { name: "Done: Set the table" }))
        .expect(status)
        .toHaveText("Sent: open table, toggle table")
        .click(button("Move Set the table"))
        .expect(status)
        .toHaveText("Sent: open table, toggle table, move table");
    }),
  );

  it.effect("never nests one control inside another", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(ListRowExample, listRowExamples.pressable.props);

      scene
        .expect(button("Set the table"))
        .toExist()
        .expect(Locator.inside(Locator.tag("button"), Locator.tag("button")))
        .toHaveCount(0);
    }),
  );
});
