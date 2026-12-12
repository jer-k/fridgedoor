import { Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { AppShell } from "#components/app-shell";
import { CalendarPage } from "./pages/calendar.ts";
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
}).make({
  init: ({ props }) => ({ route: props.route }),
  update: { ChangedRoute: ($, { route }) => $.evolve({ route }) },
  subscriptions: ({ model }) => [
    Router.subscription(AppRoute, model.route, (route) => AppMessage.ChangedRoute({ route })),
  ],
  view: (h, { route }) => {
    const content = AppRoute.match(route, {
      Today: (route) => TodayPage(h, { props: { route } }),
      Calendar: (route) => CalendarPage(h, { props: { route } }),
      Tasks: (route) => TasksPage(h, { props: { route } }),
      Settings: () => SettingsPage(h, { props: {} }),
      NotFound: () =>
        h.section(
          h.h1("Page not found"),
          h.a.attr("href", AppRoute.Tasks.href()).children("Open tasks"),
        ),
    });

    return AppShell<typeof AppMessage.Type, never, { content: typeof content }>(h, {
      props: { route },
      slots: { content },
    });
  },
});

export const App = AppNoDeps;
