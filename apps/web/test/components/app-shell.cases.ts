import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { AppShell } from "../../src/components/app-shell.ts";
import { AppRoute } from "../../src/routes.ts";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import { boardFake, boardProps, chores } from "../tasks/board-fixtures.ts";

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

    return AppShell<never, never, { content: typeof content }>(h, {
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
