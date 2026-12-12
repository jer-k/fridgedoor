import { Predicate, Schema } from "effect";
import { Html } from "effect/ui/html";
import { AppRoute } from "../routes.ts";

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
    const { view, density } = Predicate.isTagged("NotFound")(route) ? {} : route.search;
    const search = { view, density };
    const today = Predicate.isTagged("Today")(route);
    const tasks = Predicate.isTagged("Tasks")(route);
    const settings = Predicate.isTagged("Settings")(route);
    const wall = (today || tasks) && search.density === "wall";

    return h.div
      .class("app")
      .attr("data-wall", wall ? "" : undefined)
      .children(
        h.nav
          .class("app-nav")
          .attr("aria-label", "Main navigation")
          .children(
            h.img
              .class("app-mark")
              .attrs({ src: "/icons/fridgedoor.svg", alt: "", width: "32", height: "32" }),
            h.a
              .attrs({
                href: AppRoute.Today.href({ search: today ? route.search : search }),
                "aria-current": today ? "page" : undefined,
              })
              .children("Today"),
            h.a
              .attrs({
                href: AppRoute.Tasks.href({ search }),
                "aria-current": tasks ? "page" : undefined,
              })
              .children("Tasks"),
            h.a
              .attrs({
                href: AppRoute.Settings.href({ search }),
                "aria-current": settings ? "page" : undefined,
              })
              .children("Settings"),
          ),
        h.main.class("app-main").children(h.slots.content),
      );
  },
});

export const AppShell = AppShellNoDeps;
