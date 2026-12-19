import { Component, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { AppShell } from "./shell/app-shell.ts";
import { CalendarPage } from "./pages/calendar.ts";
import {
  DisplayAppearanceScope,
  displayAppearanceScopeLayer,
} from "./display/display-appearance-scope.ts";
import { DisplayClient } from "./display/display-preferences.ts";
import { DisplayScreensaverClient } from "./display/display-screensaver.ts";
import { PrivatePhotoCapability } from "./display/private-photo-access.ts";
import { HomePage } from "./pages/home.ts";
import { ListsPage } from "./pages/lists.ts";
import { MealsPage } from "./pages/meals.ts";
import { SettingsPage } from "./pages/settings.ts";
import { TasksPage } from "./pages/tasks.ts";
import { TodayPage } from "./pages/today.ts";
import { AppRoute } from "./routes.ts";

export const AppMessage = UiSchema.TaggedEnum({ ChangedRoute: { route: AppRoute } });

export const AppNoDeps = Html.component({
  name: "App",
  props: Schema.Struct({ route: AppRoute }),
  model: Schema.Struct({ route: AppRoute }),
  message: AppMessage,
})
  .make({
    init: ({ props }) => ({ route: props.route }),
    update: { ChangedRoute: ($, { route }) => $.evolve({ route }) },
    subscriptions: ({ model }) => [
      Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
    ],
    view: (h, { route }) =>
      DisplayAppearanceScope(h, {
        view: ({ id, appearance, unavailable }) => {
          const content = AppRoute.match(route, {
            Home: (route) => HomePage(h, { key: AppRoute.print(route), props: { route } }),
            Today: (route) => TodayPage(h, { props: { route } }),
            Calendar: (route) => CalendarPage(h, { props: { route } }),
            Tasks: (route) => TasksPage(h, { props: { route } }),
            Lists: (route) => ListsPage(h, { props: { route } }),
            Meals: (route) => MealsPage(h, { props: { route } }),
            Settings: (route) =>
              SettingsPage(h, {
                props: {
                  wall: route.search.density === "wall",
                  displayId: id,
                  appearanceUnavailable: unavailable,
                  appearance,
                },
              }),
            NotFound: () =>
              h.section(
                h.h1("Page not found"),
                h.a.attr("href", AppRoute.Tasks.href()).children("Open tasks"),
              ),
          });

          return AppShell(h, { props: { route, appearance }, slots: { content } });
        },
      }),
  })
  .pipe(Component.provide(displayAppearanceScopeLayer));

export const App = AppNoDeps.pipe(
  Component.provide([
    DisplayClient.layer,
    DisplayScreensaverClient.layer,
    PrivatePhotoCapability.layer,
  ]),
);
