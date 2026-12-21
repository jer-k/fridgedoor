import { ZoneReview } from "#domain/zone-review";
import { Command, Head, Router, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { Schema } from "effect";
import { AppRoute } from "../routes.ts";
import { TaskBoard } from "../tasks/task-board.ts";

const TasksPageMessage = UiSchema.TaggedEnum({
  RequestedViewTaskBoard: { viewId: Schema.optional(Schema.String) },
});

export const TasksPage = Html.component({
  name: "TasksPage",
  props: Schema.Struct({
    route: AppRoute.subset(["Tasks"]),
    timeZone: Schema.String,
    zoneReview: Schema.optional(ZoneReview),
  }),
  model: Schema.Struct({}),
  message: TasksPageMessage,
}).make({
  init: () => ({}),
  update: {
    RequestedViewTaskBoard: ($, { viewId }) =>
      $.run(Router.patchSearch(AppRoute, $.props.route, { view: viewId }).pipe(Command.asNoop)),
  },
  head: () => [Head.title("Tasks · fridgedoor")],
  view: (h) =>
    TaskBoard(h, {
      props: {
        viewId: h.props.route.search.view,
        density: h.props.route.search.density,
        timeZone: h.props.timeZone,
        zoneReview: h.props.zoneReview,
        settingsHref: AppRoute.Settings.href({ search: h.props.route.search }),
        live: true,
        showRoutine: true,
        showStreaks: true,
      },
      onEmit: {
        RequestedView: ({ viewId }) => TasksPageMessage.RequestedViewTaskBoard({ viewId }),
      },
    }),
});
