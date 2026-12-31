import { it } from "@effect/vitest";
import { fromCase } from "@fridgedoor/storybook-effect-ui";
import { Effect } from "effect";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { KeepPanelFocus } from "#components/keep-panel-focus";
import { ReadOutageCases, ReadOutageExample } from "./read-outage-notice.cases.ts";

const status = HtmlLocator.role("status");

const retry = HtmlLocator.role("button", { name: "Try again to refresh this page" });

const dinner = Locator.text("Vegetable soup", { exact: true });

const tonight = HtmlLocator.role("heading", { name: "Tonight" });

it.effect("announces one dated notice and leaves the content visible after retry", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      ReadOutageExample,
      fromCase(ReadOutageCases["yesterday-on-wall"]).args,
    );

    const fallbackId = tonight.all(scene.root)[0]?.attrs?.["id"] ?? "";

    scene.expect(dinner).toExist();
    scene.expect(status).toHaveCount(1);
    scene
      .expect(status)
      .toHaveText(
        "Couldn’t refresh. Last updated Dec 20, 2026, 5:42 PM. Some actions need a fresh update.",
      );
    scene.expectMount(KeepPanelFocus({ controls: ["retry"], fallbackId })).click(retry);
    scene.expectMount(KeepPanelFocus({ controls: [], fallbackId }));
    scene.expect(status).toHaveText("");
    scene.expect(retry).toHaveCount(0);
    scene.expect(dinner).toExist();
  }),
);

it.effect("keeps retry available after a failed refresh and clears the notice on recovery", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(
      ReadOutageExample,
      fromCase(ReadOutageCases["retry-and-recovery"]).args,
    );

    const fallbackId = tonight.all(scene.root)[0]?.attrs?.["id"] ?? "";

    scene
      .expect(status)
      .toHaveText(
        "Can’t reach the server. Last updated 5:42 PM. Some actions need a fresh update.",
      );
    scene.expectMount(KeepPanelFocus({ controls: ["retry"], fallbackId })).click(retry);
    scene
      .expect(status)
      .toHaveText("Couldn’t refresh. Last updated 5:42 PM. Some actions need a fresh update.");
    scene.expect(dinner).toExist();
    scene.click(retry);
    scene.expectMount(KeepPanelFocus({ controls: [], fallbackId }));
    scene.expect(status).toHaveText("");
    scene.expect(retry).toHaveCount(0);
    scene.expect(dinner).toExist();
  }),
);
