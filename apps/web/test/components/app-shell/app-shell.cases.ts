import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { AppRoute } from "#routes";
import { FixtureAppShell } from "./fixture-app-shell.ts";
import { TaskBoardNoDeps } from "#tasks/components/task-board";
import { boardFake, boardProps, chores } from "../../tasks/components/board-fixtures.ts";

const AppShellExample = Html.component({
  name: "AppShellExample",
  props: Schema.Struct({
    density: Schema.optional(Schema.Literal("wall")),
    error: Schema.optional(Schema.Literal("unavailable")),
  }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const search = { density: h.props.density };

    const content = TaskBoardNoDeps(h, {
      props: {
        ...boardProps,
        ...search,
        initialError: h.props.error,
        settingsHref: AppRoute.Settings.href({ search }),
      },
    });

    return FixtureAppShell(h, {
      props: { route: AppRoute.Tasks({ search }) },
      slots: { content },
    });
  },
});

export const AppShellCases = Case.make(AppShellExample, {
  board: { props: {}, layer: boardFake(chores) },
  wall: { props: { density: "wall" }, layer: boardFake(chores) },
  "error-toast": { props: { error: "unavailable" }, layer: boardFake(chores) },
  "first-run": { props: {}, layer: boardFake([], []) },
});
