import {
  defaultTodayWidgets,
  DisplayVersion,
  type TodayLayout,
  type TodayLayoutWrite,
  TodayWidgetId,
  TodayWidgets,
} from "@fridgedoor/domain/displays";
import { Conflict, DatabaseUnavailable } from "@fridgedoor/domain/shared";
import { Context, Effect, Layer, Option, Schema } from "effect";
import { SqlClient } from "effect/sql";
import { HouseholdChanges } from "../changes/household-changes.ts";
import { todayLayoutsTable } from "../migrations/index.ts";

interface LayoutRow {
  readonly version: number;
  readonly widgets: string;
}

const storedWidgets = Schema.fromJsonString(Schema.NullOr(Schema.Array(Schema.JsonObject)));

const decodeWidgets = Schema.decodeUnknownOption(storedWidgets);

const decodeKnown = Schema.decodeUnknownOption(TodayWidgets);

const isKnown = Schema.is(TodayWidgetId);

const encodeWidgets = Schema.encodeSync(Schema.fromJsonString(Schema.NullOr(TodayWidgets)));

function completeWrite(
  widgets: (typeof TodayLayoutWrite.Type)["widgets"],
  current: (typeof TodayLayout.Type)["widgets"],
) {
  if (widgets === null || widgets.length === defaultTodayWidgets.length) return widgets;

  const index = current.findIndex(({ id }) => id === "rewards-progress");
  const rewards = current[index];

  return rewards === undefined
    ? widgets
    : [...widgets.slice(0, index), rewards, ...widgets.slice(index)];
}

/** Keep newer widgets in their stored slots when an older server edits the rest. */
function mergeWidgets(
  saved: typeof storedWidgets.Type,
  widgets: (typeof TodayLayoutWrite.Type)["widgets"],
) {
  if (widgets === null || saved === null) return encodeWidgets(widgets);

  const merged: Array<Schema.JsonObject> = [...widgets];

  for (const [index, widget] of saved.entries()) {
    if (!isKnown(widget["id"])) merged.splice(index, 0, widget);
  }

  return JSON.stringify(merged);
}

const isDisplayVersion = Schema.is(DisplayVersion);

function layout(
  id: string,
  version: number,
  saved: (typeof TodayLayoutWrite.Type)["widgets"],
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

  const read = Effect.fnUntraced(function* (id: string) {
    const [row] = yield* sql<LayoutRow>`SELECT version, widgets FROM ${table} WHERE id = ${id}`;

    if (row === undefined) return { current: layout(id, 0, null), saved: null };

    const saved = Option.getOrUndefined(decodeWidgets(row.widgets));

    const known =
      saved == null
        ? saved
        : Option.getOrUndefined(decodeKnown(saved.filter((widget) => isKnown(widget["id"]))));

    return {
      current: layout(id, row.version, known ?? null),
      saved: known === undefined ? undefined : saved,
    };
  });

  const get = (id: string) =>
    read(id).pipe(
      Effect.map(({ current }) => current),
      Effect.mapError(() => new DatabaseUnavailable()),
    );

  const update = Effect.fnUntraced(
    function* (id: string, { version, widgets }: typeof TodayLayoutWrite.Type) {
      const matches = (current: typeof TodayLayout.Type) =>
        (version === current.version || version === current.version - 1) &&
        encodeWidgets(completeWrite(widgets, current.widgets)) ===
          encodeWidgets(current.customized ? current.widgets : null);

      const { current, saved } = yield* read(id);

      if (saved !== undefined && matches(current)) return current;

      const next = version + 1;

      if (current.version !== version || !isDisplayVersion(next))
        return yield* new Conflict({ id });

      if (saved === undefined && widgets !== null) return yield* new Conflict({ id });

      const completed = completeWrite(widgets, current.widgets);
      const encoded = mergeWidgets(saved ?? null, completed);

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

        return layout(id, written.version, completed);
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
