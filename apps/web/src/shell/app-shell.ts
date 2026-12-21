import { ListKitchenTimers } from "#queries/kitchen-timers";
import { DisplayColorScheme, DisplayId, DisplayPalette } from "@fridgedoor/domain/displays";
import { Predicate, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { DemoScreensaver } from "../display/demo-screensaver.ts";
import { FinishedTimers } from "../kitchen-timers/finished-timers.ts";
import { ReminderCenter } from "../reminders/reminder-center.ts";
import { AppRoute } from "../routes.ts";
import { GuardCompletionPress } from "../tasks/completion-press.ts";
import { DocumentAppearance } from "./document-appearance.ts";
import {
  isWallIdleView,
  wallIdleReturnLayer,
  WallIdleReturnNoDeps,
  WallNightClock,
} from "./wall-idle-return.ts";

const Message = UiSchema.TaggedEnum({ WokeWallDisplay: {} });

const RefreshTimersOnWake = Command.make("shell/RefreshTimersOnWake", {}, () =>
  ListKitchenTimers.invalidate(),
);

export const AppShellNoDeps = Html.component({
  name: "AppShell",
  props: Schema.Struct({
    route: AppRoute,
    displayId: Schema.optionalKey(Schema.NullOr(DisplayId)),
    deviceTimeZone: Schema.optionalKey(Schema.String),
    appearance: Schema.optionalKey(
      Schema.Struct({ colorScheme: DisplayColorScheme, palette: DisplayPalette }),
    ),
  }),
  slots: ["content"],
  model: Schema.Struct({}),
  message: Message,
}).make({
  init: () => ({}),
  update: {
    WokeWallDisplay: ($) =>
      AppRoute.guards.Today($.props.route)
        ? $.run(RefreshTimersOnWake.make().pipe(Command.asNoop))
        : $.model,
  },
  view: (h) => {
    const { route, appearance, displayId, deviceTimeZone } = h.props;

    const { view, density: routeDensity } = Predicate.isTagged("NotFound")(route)
      ? {}
      : route.search;

    const density = routeDensity === "wall" ? routeDensity : undefined;
    const taskSearch = { view, density };
    const today = Predicate.isTagged("Today")(route);
    const calendar = Predicate.isTagged("Calendar")(route);
    const tasks = Predicate.isTagged("Tasks")(route);
    const lists = Predicate.isTagged("Lists")(route);
    const meals = Predicate.isTagged("Meals")(route);
    const settings = Predicate.isTagged("Settings")(route);
    const wall = isWallIdleView(route);

    const calendarSearch = {
      view,
      density,
      member: today || calendar ? route.search.member : undefined,
    };

    const main = h.main.class("app-main");

    const nav = h.nav
      .class("app-nav")
      .attrs({ "aria-label": "Main navigation", "data-density": density })
      .children(
        h.img
          .class("app-mark")
          .attrs({ src: "/icons/fridgedoor.svg", alt: "", width: "32", height: "32" }),
        h.a
          .attrs({
            href: AppRoute.Today.href({ search: calendarSearch }),
            "aria-current": today ? "page" : undefined,
          })
          .children("Today"),
        h.a
          .attrs({
            href: calendar
              ? AppRoute.print(route)
              : AppRoute.Calendar.href({ search: calendarSearch }),
            "aria-current": calendar ? "page" : undefined,
          })
          .children("Calendar"),
        h.a
          .attrs({
            href: AppRoute.Tasks.href({ search: taskSearch }),
            "aria-current": tasks ? "page" : undefined,
          })
          .children("Tasks"),
        h.a
          .attrs({
            href: lists ? AppRoute.print(route) : AppRoute.Lists.href({ search: taskSearch }),
            "aria-current": lists ? "page" : undefined,
          })
          .children("Lists"),
        h.a
          .attrs({
            href: meals ? AppRoute.print(route) : AppRoute.Meals.href({ search: taskSearch }),
            "aria-current": meals ? "page" : undefined,
          })
          .children("Meals"),
        h.a
          .attrs({
            href: AppRoute.Settings.href({ search: taskSearch }),
            "aria-current": settings ? "page" : undefined,
          })
          .children("Settings"),
      );

    return WallIdleReturnNoDeps(h, {
      props: { route },
      onEmit: { Woke: () => Message.WokeWallDisplay() },
      view: (idle) => {
        const app = h.div.class("app").attrs({
          "data-wall": wall ? "" : undefined,
          inert: idle.dimmed || idle.screensaver !== null ? "" : undefined,
        });

        return (wall ? idle.screensaverShell(h.div) : h.div).children(
          appearance !== undefined &&
            h.span.attr("hidden", "").onMount(DocumentAppearance(appearance)),
          (idle.enabled ? idle.zone(app) : app).children(
            nav,
            (today || tasks ? main.onMount(GuardCompletionPress({})) : main).children(
              displayId != null &&
                deviceTimeZone !== undefined &&
                ReminderCenter(h, {
                  key: displayId,
                  props: {
                    id: displayId,
                    timeZone: deviceTimeZone,
                    paused: idle.dimmed || idle.screensaver !== null,
                    wall: density === "wall",
                  },
                }),
              h.slots.content,
            ),
          ),
          idle.watchTimers &&
            FinishedTimers(h, {
              key: "screensaver-guard",
              props: { refreshOnHouseholdChange: !today, screensaverGuard: true },
            }),
          idle.screensaver !== null &&
            DemoScreensaver(h, {
              props: {
                slideSeconds: idle.screensaver.slideSeconds,
                display: { id: idle.screensaver.id, version: idle.screensaver.version },
              },
              slots: {
                wake: idle
                  .screensaverWakeButton(
                    h.button.class("demo-screensaver-wake").attr("type", "button"),
                  )
                  .children(h.span("Wake display")),
              },
            }),
          idle.dimmed &&
            h.div
              .class("wall-night-clock")
              .children(
                WallNightClock(h),
                FinishedTimers(h, { props: { refreshOnHouseholdChange: !today } }),
                idle
                  .wakeButton(h.button.class("wall-night-wake").attr("type", "button"))
                  .children(h.span("Wake display")),
              ),
        );
      },
    });
  },
});

export const AppShell = AppShellNoDeps.pipe(Component.provide(wallIdleReturnLayer));
