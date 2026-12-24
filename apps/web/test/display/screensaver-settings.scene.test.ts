import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { SettleOnEnter } from "../../src/components/ui/number-input.ts";
import { DisplayReadFailed } from "../../src/display/display-preferences.ts";
import {
  SaveScreensaver,
  ScreensaverMessage as Message,
  ScreensaverSettingsNoDeps,
} from "../../src/display/screensaver-settings.ts";
import { defaultScreensaver, screensaverProps } from "./screensaver-settings.cases.ts";

const numberBox = (index: number) =>
  Locator.make(`number box ${index}`, (root) =>
    Locator.className("isolate")
      .all(root)
      .slice(index, index + 1),
  );

it.effect("keeps peer actions and edited fields available throughout repeated refreshes", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ScreensaverSettingsNoDeps, screensaverProps);
    const timing = HtmlLocator.role("textbox", { name: "Start after (seconds)" });
    const toggle = HtmlLocator.role("switch", { name: "Enable demo slideshow" });
    const keep = HtmlLocator.role("button", { name: "Keep my changes" });
    const discard = HtmlLocator.role("button", { name: "Use saved settings" });
    const peer = { ...defaultScreensaver, version: 1, idleSeconds: 600 };

    scene
      .loaded("screensaver", defaultScreensaver)
      .expectMount(numberBox(0), SettleOnEnter({}))
      .expectMount(numberBox(1), SettleOnEnter({}))
      .click(toggle);
    scene.loaded("screensaver", peer).loaded("screensaver", peer, { waiting: true });
    scene.expect(keep).toBeDisabled(false);
    scene.expect(discard).toBeDisabled(false);
    scene.click(toggle);
    scene.loadFailed("screensaver", new DisplayReadFailed({ reason: "server" }));
    scene.expect(keep).toBeDisabled(false);
    scene.expect(timing).toHaveValue("300");

    scene.click(keep).resolve(HtmlCommand.Focus, { found: true });
    scene.expect(keep).toBeAbsent();
    scene.expect(timing).toHaveValue("300");
  }),
);

it.effect("disables the reload of a conflicting save while the saved settings refresh", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ScreensaverSettingsNoDeps, screensaverProps);
    const reload = HtmlLocator.role("button", { name: "Reload saved settings" });

    scene
      .loaded("screensaver", defaultScreensaver)
      .expectMount(numberBox(0), SettleOnEnter({}))
      .expectMount(numberBox(1), SettleOnEnter({}))
      .click(HtmlLocator.role("switch", { name: "Enable demo slideshow" }))
      .submit(HtmlLocator.role("button", { name: "Save screensaver" }))
      .resolve(HtmlCommand.Focus, { found: true })
      .resolve(SaveScreensaver, Message.FinishedSave({ saved: null, issue: "conflict" }));
    scene.expect(reload).toHaveAttribute("aria-disabled", false);
    scene.loaded("screensaver", defaultScreensaver, { waiting: true });
    scene.expect(reload).toHaveAttribute("aria-disabled", "true");
  }),
);
