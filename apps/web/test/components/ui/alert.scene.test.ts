/* oxlint-disable fridgedoor/no-library-restyle -- these tests prove restyling is rejected */
import { describe, expect, it } from "@effect/vitest";
import { Context, Effect } from "effect";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { Alert } from "../../../src/components/ui/alert.ts";
import { alertExamples, AlertExample, AlertShowcase } from "./alert.cases.ts";

const button = (name: string) => HtmlLocator.role("button", { name });

const alert = HtmlLocator.role("alert");

/** The attribute, since `output` has the status role by itself. */
const status = Locator.attr("role", "status");

const image = (name: string) => HtmlLocator.role("img", { name });

class Hints extends Context.Service<Hints, { readonly hint: string }>()("test/Hints") {}

const closedApi = <M>(h: Html.H<M>, action: View.Element<M, Hints>) => {
  // @ts-expect-error: there is no class option.
  Alert(h, { message: "Saved.", class: "wide" });
  // @ts-expect-error: there is no className option.
  Alert(h, { message: "Saved.", className: "wide" });
  // @ts-expect-error: there is no style option.
  Alert(h, { message: "Saved.", style: { inlineSize: "100%" } });
  // @ts-expect-error: a finished element takes no classes.
  Alert(h, { message: "Saved." }).class("wide");
  // @ts-expect-error: a finished element takes no styles.
  Alert(h, { message: "Saved." }).style({ inlineSize: "100%" });
  // @ts-expect-error: only a live alert may wait for its message.
  Alert(h, { title: "Saved" });

  const hinted = Alert(h, { message: "Saved.", action });
  const required: View.Element<M, Hints> = hinted;
  // @ts-expect-error: the action's service requirement is kept.
  const free: View.Element<M> = hinted;

  return [required, free];
};

describe("Alert", () => {
  it("keeps its API closed to callers", () => {
    expect(closedApi).toBeTypeOf("function");
  });

  it.effect("has no live role when it was there from the start", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(AlertExample, alertExamples.danger.props);

      scene.expect(alert).toBeAbsent().expect(status).toBeAbsent().expect(image("Error")).toExist();
    }),
  );

  it.effect("names each tone's icon and keeps actions", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(AlertShowcase, {});

      for (const [tone, name] of [
        ["info", "Info"],
        ["success", "Success"],
        ["warning", "Warning"],
        ["danger", "Error"],
      ] as const) {
        const single = yield* HtmlScene.make(AlertExample, { tone, message: "Saved." });

        single.expect(image(name)).toExist();
      }

      scene.expect(button("Open calendar")).toExist().expect(button("Try again")).toHaveCount(2);
    }),
  );

  it.effect("fills a live region that was already there", () =>
    Effect.gen(function* () {
      const scene = yield* HtmlScene.make(AlertExample, alertExamples.appears.props);

      scene
        .expect(alert)
        .toHaveText("")
        .expect(button("Try again"))
        .toBeAbsent()
        .click(button("Save dinner"))
        .expect(alert)
        .toHaveText(/Couldn't save the dinner.*Check the connection and try again\./)
        .click(button("Try again"))
        .expect(Locator.tag("output"))
        .toHaveText("Retries: 1");
    }),
  );

  it.effect("is a polite status for every tone but danger", () =>
    Effect.gen(function* () {
      for (const tone of ["info", "success", "warning"] as const) {
        const scene = yield* HtmlScene.make(AlertExample, {
          tone,
          message: "Saved.",
          live: true,
        });

        scene
          .expect(status)
          .toHaveText(/Saved\./)
          .expect(alert)
          .toBeAbsent();
      }
    }),
  );
});
