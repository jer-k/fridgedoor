import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { AppShellNoDeps } from "../../src/components/app-shell.ts";
import { AppRoute } from "../../src/routes.ts";

it.effect("shows the active destination and carries the board preferences into Settings", () =>
  Effect.gen(function* () {
    const search = { view: "by-person", density: "wall" } as const;
    const scene = yield* HtmlScene.make(AppShellNoDeps, { route: AppRoute.Tasks({ search }) });

    scene.expect(Locator.attr("aria-current", "page")).toHaveText("Tasks");
    scene.expect(Locator.text("Settings")).toHaveAttributes({
      href: AppRoute.Settings.href({ search }),
    });
  }),
);
