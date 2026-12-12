import { Predicate, Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";
import { AppRoute } from "../routes.ts";
import { wallIdleReturnLayer, WallIdleReturnNoDeps } from "./wall-idle-return.ts";

export const AppShellNoDeps = Html.component({
  name: "AppShell",
  props: Schema.Struct({ route: AppRoute }),
  slots: ["content"],
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const { route } = h.props;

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
    const wall = (today || calendar || tasks || lists || meals) && density === "wall";

    const calendarSearch = {
      view,
      density,
      member: today || calendar ? route.search.member : undefined,
    };

    const content = [
      h.nav
        .class("app-nav")
        .attr("aria-label", "Main navigation")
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
        ),
      h.main.class("app-main").children(h.slots.content),
    ];

    return WallIdleReturnNoDeps(h, {
      props: { route },
      view: (idle) => {
        const app = h.div.class("app").attr("data-wall", wall ? "" : undefined);

        return (idle.enabled ? idle.zone(app) : app).children(content);
      },
    });
  },
});

export const AppShell = AppShellNoDeps.pipe(Component.provide(wallIdleReturnLayer));
