import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { AppShell } from "../../src/components/app-shell.ts";
import { FirstRun } from "../../src/components/first-run.ts";
import { AppRoute } from "../../src/routes.ts";
import { TaskBoardNoDeps } from "../../src/tasks/task-board.ts";
import { boardFake, boardProps, chores } from "../tasks/board-fixtures.ts";

const AppShellExample = Html.component({
  name: "AppShellExample",
  props: Schema.Struct({ density: Schema.optional(Schema.Literal("wall")), empty: Schema.Boolean }),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: {},
  view: (h) => {
    const search = { density: h.props.density };

    const content = h.props.empty
      ? FirstRun(h, { props: { settingsHref: AppRoute.Settings.href({ search }) } })
      : TaskBoardNoDeps(h, { props: { ...boardProps, ...search } });

    return AppShell<never, never, { content: typeof content }>(h, {
      props: { route: AppRoute.Tasks({ search }) },
      slots: { content },
    });
  },
});

export const AppShellCases = Case.make(AppShellExample, {
  board: { props: { empty: false }, layer: boardFake(chores) },
  wall: { props: { empty: false, density: "wall" }, layer: boardFake(chores) },
  "first-run": { props: { empty: true }, layer: boardFake([]) },
});
