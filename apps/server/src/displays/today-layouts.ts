import {
  defaultTodayWidgets,
  DisplayVersion,
  type TodayLayout,
  type TodayLayoutWrite,
  TodayWidgets,
} from "@fridgedoor/domain/displays";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { todayLayoutsTable } from "../migrations/index.ts";

interface LayoutRow {
  readonly version: number;
  readonly widgets: string;
}

const storedWidgets = Schema.fromJsonString(Schema.NullOr(TodayWidgets));

const decodeWidgets = Schema.decodeUnknownEffect(storedWidgets);

const encodeWidgets = Schema.encodeSync(storedWidgets);

const isDisplayVersion = Schema.is(DisplayVersion);

function layout(
  id: string,
  version: number,
  saved: typeof storedWidgets.Type,
): typeof TodayLayout.Type {
  const widgets =
    saved === null
      ? defaultTodayWidgets
      : [
          ...saved,
          ...defaultTodayWidgets.filter(({ id }) => !saved.some((widget) => widget.id === id)),
        ];

  return { id, version, customized: saved !== null, widgets };
}

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const table = sql(todayLayoutsTable);

  const get = Effect.fnUntraced(
    function* (id: string) {
      const [row] = yield* sql<LayoutRow>`SELECT version, widgets FROM ${table} WHERE id = ${id}`;

      if (row === undefined) return layout(id, 0, null);

      return layout(id, row.version, yield* decodeWidgets(row.widgets));
    },
    Effect.mapError(() => new DatabaseUnavailable()),
  );

  const update = Effect.fnUntraced(
    function* (id: string, { version, widgets }: typeof TodayLayoutWrite.Type) {
      const encoded = encodeWidgets(widgets);

      const matches = (current: typeof TodayLayout.Type) =>
        (version === current.version || version === current.version - 1) &&
        encoded === encodeWidgets(current.customized ? current.widgets : null);

      const current = yield* get(id);

      if (matches(current)) return current;

      const next = version + 1;

      if (current.version !== version || !isDisplayVersion(next))
        return yield* new Conflict({ id });

      const [written] =
        version === 0
          ? yield* sql<Pick<LayoutRow, "version">>`
            INSERT INTO ${table} (id, version, widgets) VALUES (${id}, ${next}, ${encoded})
            ON CONFLICT (id) DO NOTHING RETURNING version
          `
          : yield* sql<Pick<LayoutRow, "version">>`
            UPDATE ${table} SET version = ${next}, widgets = ${encoded}
            WHERE id = ${id} AND version = ${version} RETURNING version
          `;

      if (written !== undefined) {
        yield* notify;

        return layout(id, written.version, widgets);
      }

      const latest = yield* get(id);

      if (matches(latest)) return latest;

      return yield* new Conflict({ id });
    },
    sql.withTransaction,
    Effect.catchTag("SqlError", () => Effect.fail(new DatabaseUnavailable())),
  );

  return { get, update };
});

export class TodayLayoutStore extends Context.Service<
  TodayLayoutStore,
  Effect.Success<typeof make>
>()("@fridgedoor/server/TodayLayoutStore") {
  static readonly layer = Layer.effect(this, make);
}
