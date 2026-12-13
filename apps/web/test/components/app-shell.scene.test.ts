import { it } from "@effect/vitest";
import { Effect } from "effect";
import { HtmlScene } from "effect/ui/html/testing";
import { Locator } from "effect/ui/testing";
import { AppShellNoDeps } from "../../src/components/app-shell.ts";
import { AppRoute } from "../../src/routes.ts";
import { GuardCompletionPress } from "../../src/tasks/completion-press.ts";

it.effect("shows the active destination and carries the board preferences into Settings", () =>
  Effect.gen(function* () {
    const search = { view: "by-person", density: "wall" } as const;
    const scene = yield* HtmlScene.make(AppShellNoDeps, { route: AppRoute.Tasks({ search }) });

    scene.expectMount(GuardCompletionPress({}));
    scene.expect(Locator.attr("aria-current", "page")).toHaveText("Tasks");
    scene.expect(Locator.text("Settings")).toHaveAttributes({
      href: AppRoute.Settings.href({ search }),
    });
    scene.expect(Locator.text("Today")).toHaveAttributes({ href: AppRoute.Today.href({ search }) });
  }),
);

it.effect("keeps the task view and wall density available when navigating from Today", () =>
  Effect.gen(function* () {
    const search = { view: "by-time-of-day", density: "wall" } as const;
    const today = { ...search, member: "ada" };

    const scene = yield* HtmlScene.make(AppShellNoDeps, {
      route: AppRoute.Today({ search: today }),
    });

    scene.expectMount(GuardCompletionPress({}));
    scene.expect(Locator.attr("aria-current", "page")).toHaveText("Today");
    scene.expect(Locator.attr("data-wall")).toExist();
    scene
      .expect(Locator.text("Today"))
      .toHaveAttributes({ href: AppRoute.Today.href({ search: today }) });
    scene
      .expect(Locator.text("Calendar"))
      .toHaveAttributes({ href: AppRoute.Calendar.href({ search: today }) });
    scene.expect(Locator.text("Tasks")).toHaveAttributes({ href: AppRoute.Tasks.href({ search }) });
    scene
      .expect(Locator.text("Settings"))
      .toHaveAttributes({ href: AppRoute.Settings.href({ search }) });
  }),
);

it.effect("keeps the list deep link and wall navigation when Lists is active", () =>
  Effect.gen(function* () {
    const search = { view: "by-person", density: "wall" } as const;
    const route = AppRoute.Lists({ search: { ...search, list: "groceries" } });
    const scene = yield* HtmlScene.make(AppShellNoDeps, { route });

    scene.expect(Locator.attr("data-wall")).toExist();
    scene.expect(Locator.attr("aria-current", "page")).toHaveText("Lists");
    scene.expect(Locator.text("Lists")).toHaveAttributes({ href: AppRoute.print(route) });
    scene.expect(Locator.text("Tasks")).toHaveAttributes({ href: AppRoute.Tasks.href({ search }) });
    scene
      .expect(Locator.text("Settings"))
      .toHaveAttributes({ href: AppRoute.Settings.href({ search }) });
  }),
);

it.effect("keeps the dinner date deep link and wall navigation when Meals is active", () =>
  Effect.gen(function* () {
    const search = { view: "by-person", density: "wall" } as const;
    const route = AppRoute.Meals({ search: { ...search, date: "2026-12-10" } });
    const scene = yield* HtmlScene.make(AppShellNoDeps, { route });

    scene.expect(Locator.attr("data-wall")).toExist();
    scene.expect(Locator.attr("aria-current", "page")).toHaveText("Meals");
    scene.expect(Locator.text("Meals")).toHaveAttributes({ href: AppRoute.print(route) });
    scene.expect(Locator.text("Lists")).toHaveAttributes({ href: AppRoute.Lists.href({ search }) });
    scene
      .expect(Locator.text("Settings"))
      .toHaveAttributes({ href: AppRoute.Settings.href({ search }) });
  }),
);

it.effect(
  "shows Calendar as active and carries the task preferences into the other destinations",
  () =>
    Effect.gen(function* () {
      const search = { view: "by-person", density: "wall" } as const;

      const route = AppRoute.Calendar({
        search: { ...search, date: "2026-12-12", calendarView: "agenda", member: "ada" },
      });

      const scene = yield* HtmlScene.make(AppShellNoDeps, { route });

      scene.expect(Locator.attr("aria-current", "page")).toHaveText("Calendar");
      scene.expect(Locator.attr("data-wall")).toExist();
      scene.expect(Locator.text("Calendar")).toHaveAttributes({ href: AppRoute.print(route) });
      scene
        .expect(Locator.text("Today"))
        .toHaveAttributes({ href: AppRoute.Today.href({ search: { ...search, member: "ada" } }) });
      scene
        .expect(Locator.text("Tasks"))
        .toHaveAttributes({ href: AppRoute.Tasks.href({ search }) });
      scene
        .expect(Locator.text("Settings"))
        .toHaveAttributes({ href: AppRoute.Settings.href({ search }) });
    }),
);
