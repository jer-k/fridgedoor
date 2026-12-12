import { Head } from "effect/ui";
import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { AppRoute } from "../routes.ts";
import { TodayDashboard } from "../today/today-dashboard.ts";

export const TodayPage = Html.component({
  name: "TodayPage",
  props: Schema.Struct({ route: AppRoute.subset(["Today"]) }),
  model: Schema.Struct({ timeZone: Schema.String, locale: Schema.String }),
  message: Schema.Never,
}).make({
  init: () => {
    const { timeZone, locale } = Intl.DateTimeFormat().resolvedOptions();

    return { timeZone, locale };
  },
  update: {},
  head: () => [Head.title("Today · fridgedoor")],
  view: (h, { timeZone, locale }) =>
    TodayDashboard(h, {
      props: {
        timeZone,
        locale,
        density: h.props.route.search.density,
        taskBoardHref: AppRoute.Tasks.href({ search: h.props.route.search }),
      },
    }),
});
