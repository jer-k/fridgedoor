import { defaultDisplayDetails } from "@fridgedoor/domain/displays";
import { Effect, Layer, Schema } from "effect";
import { Command, Component, Router } from "effect/ui";
import { Html } from "effect/ui/html";
import { DisplayClient, readCachedDisplay } from "../display/display-preferences.ts";
import { AppRoute } from "../routes.ts";

const Home = AppRoute.subset(["Home"]);

const launchRoutes = {
  today: AppRoute.Today,
  calendar: AppRoute.Calendar,
  tasks: AppRoute.Tasks,
};

class OpenDisplayHome extends Command.Service<OpenDisplayHome>()("display/OpenHome", {
  args: { route: Home },
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const router = yield* Router.Router;
      const client = yield* DisplayClient;

      return Effect.fnUntraced(function* ({ route }) {
        const start = router.location();

        const { launch, density } = yield* client.get.pipe(
          Effect.timeout("1 second"),
          Effect.catch(() => Effect.sync(() => readCachedDisplay() ?? defaultDisplayDetails)),
        );

        if (start.seq !== router.location().seq) return;

        const search = {
          view: route.search.view,
          density: (route.search.density ?? density) === "wall" ? ("wall" as const) : undefined,
        };

        const target = launchRoutes[launch];

        yield* router.replace(target({ search }));
      });
    }),
  );
}

export const HomePageNoDeps = Html.component({
  name: "HomePage",
  props: Schema.Struct({ route: Home }),
  model: Schema.Null,
  message: Schema.Never,
  restore: false,
}).make({
  init: ($) => $.set(null).run(OpenDisplayHome.make({ route: $.props.route }).pipe(Command.asNoop)),
  update: {},
  view: (h) => h.p.attr("role", "status").children("Opening your display…"),
});

export const HomePage = HomePageNoDeps.pipe(
  Component.provide(OpenDisplayHome.layer.pipe(Layer.provide(DisplayClient.layer))),
);
