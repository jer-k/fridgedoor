import { GetTodayLayout } from "#displays/queries/get-today-layout";
import { defaultTodayWidgets, type TodayLayout } from "@fridgedoor/domain/displays";
import { Effect, Layer, Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";
import { SaveTodayLayout, TodayLayoutEditorNoDeps } from "#displays/components/today-layout-editor";

export const defaultLayout = {
  id: "60fceb7f-feba-47b6-9c3e-d90040d62bb4",
  version: 0,
  customized: false,
  widgets: defaultTodayWidgets,
} satisfies typeof TodayLayout.Type;

const TodayLayoutExample = Html.component({
  name: "TodayLayoutExample",
  model: Schema.Struct({}),
  message: Schema.Never,
  queries: { layout: { query: GetTodayLayout, args: () => ({}) } },
}).make({
  init: () => ({}),
  update: {},
  view: (h) => TodayLayoutEditorNoDeps(h, { props: { layout: h.queries.layout } }),
});

const layouts = Layer.suspend(() => {
  let current: typeof TodayLayout.Type = defaultLayout;

  return Layer.mergeAll(
    GetTodayLayout.toLayer(() => Effect.sync(() => current)),
    SaveTodayLayout.toLayer(({ id, payload }) =>
      Effect.sync(() => {
        const widgets = payload.widgets ?? defaultTodayWidgets;
        current = {
          id,
          version: payload.version + 1,
          customized: payload.widgets !== null,
          widgets: [...widgets, ...defaultTodayWidgets.slice(widgets.length)],
        };

        return current;
      }),
    ),
  );
});

export const TodayLayoutEditorCases = Case.make(TodayLayoutExample, {
  defaults: { props: {}, layer: layouts },
});
