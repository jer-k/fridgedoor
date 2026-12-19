import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlCommand } from "effect/ui/html";
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing";
import { DisplayReadFailed } from "../../src/display/display-preferences.ts";
import { ScreensaverSettingsNoDeps } from "../../src/display/screensaver-settings.ts";
import { defaultScreensaver, screensaverProps } from "./screensaver-settings.cases.ts";

it.effect("keeps peer actions and edited fields available throughout repeated refreshes", () =>
  Effect.gen(function* () {
    const scene = yield* HtmlScene.make(ScreensaverSettingsNoDeps, screensaverProps);
    const timing = HtmlLocator.role("spinbutton", { name: "Start after (seconds)" });
    const keep = HtmlLocator.role("button", { name: "Keep my changes" });
    const discard = HtmlLocator.role("button", { name: "Use saved settings" });
    const peer = { ...defaultScreensaver, version: 1, idleSeconds: 600 };

    scene.loaded("screensaver", defaultScreensaver).type(timing, "120");
    scene.loaded("screensaver", peer).loaded("screensaver", peer, { waiting: true });
    scene.expect(keep).toBeDisabled(false);
    scene.expect(discard).toBeDisabled(false);
    scene.type(timing, "150");
    scene.loadFailed("screensaver", new DisplayReadFailed({ reason: "server" }));
    scene.expect(keep).toBeDisabled(false);
    scene.expect(timing).toHaveValue("150");

    scene.click(keep).resolve(HtmlCommand.Focus, { found: true });
    scene.expect(keep).toBeAbsent();
    scene.expect(timing).toHaveValue("150");
  }),
);
