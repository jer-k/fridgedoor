import { Conflict, NotFound } from "@fridgedoor/domain/shared";
import {
  dinnerRangeLimit,
  InvalidDinnerRange,
  Meal,
  type DinnerDay,
  type DinnerWrite,
  type MealDetails,
} from "@fridgedoor/domain/dinners";
import { Array as Arr, Context, Effect, Layer, Order, Schema, type Types } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient, type Statement } from "effect/sql";
import { Temporal } from "temporal-polyfill";
import { dinnersTable, mealsTable } from "../migrations/index.ts";
import { HouseholdChanges } from "../changes/household-changes.ts";

const mealContent = Meal.mapFields(({ id: _id, version: _version, ...fields }) => fields);

type MealContent = typeof mealContent.Type;

const recipeKeys = ["instructions", "prepMinutes", "portions"] as const;

const recipeFields = Schema.Array(Schema.Literals(recipeKeys));

const mealData = Schema.fromJsonString(
  Schema.Struct({
    ...mealContent.fields,
    writtenRecipeFields: Schema.optionalKey(recipeFields),
  }),
);

const decodeMealData = Schema.decodeEffect(mealData);

const encodeMealData = Schema.encodeEffect(mealData);

const sameMealContent = Schema.toEquivalence(mealContent);

const sameRecipeFields = Schema.toEquivalence(recipeFields);

const suppliedRecipeFields = (details: MealDetails) =>
  recipeKeys.filter((field) => Object.hasOwn(details, field));

const mergeMealDetails = (details: MealDetails, current?: MealContent): MealContent => {
  const content: Types.Mutable<MealContent> = {
    name: details.name,
    ingredients: details.ingredients ?? [],
  };

  const instructions = details.instructions ?? current?.instructions;

  const prepMinutes =
    details.prepMinutes === undefined ? current?.prepMinutes : details.prepMinutes;

  const portions = details.portions === undefined ? current?.portions : details.portions;

  if (instructions?.length) content.instructions = instructions;

  if (prepMinutes != null) content.prepMinutes = prepMinutes;

  if (portions != null) content.portions = portions;

  return content;
};

interface Revision {
  readonly version: string;
  readonly previous_version: string | null;
}

interface MealRow extends Revision {
  readonly id: string;
  readonly data: string;
}

interface DinnerRow extends Revision {
  readonly date: string;
  readonly text: string | null;
  readonly meal_id: string | null;
  readonly meal_data: string | null;
  readonly meal_version: string | null;
}

const matchesWrite = (row: Revision, expected: string | null) =>
  row.version === expected || row.previous_version === expected;

const readMeal = Effect.fn(function* (id: string, data: string, version: string) {
  const { writtenRecipeFields: _writtenRecipeFields, ...content } = yield* decodeMealData(data);

  return { id, ...content, version };
});

/** Match the applied revision and recipe field presence before comparing the saved values. */
const replayMeal = Effect.fn(function* (
  row: MealRow,
  details: MealDetails,
  expected: string | null,
) {
  const { writtenRecipeFields, ...content } = yield* decodeMealData(row.data);

  if (
    row.previous_version !== expected ||
    !sameRecipeFields(writtenRecipeFields ?? [], suppliedRecipeFields(details)) ||
    !sameMealContent(content, mergeMealDetails(details, expected === null ? undefined : content))
  ) {
    return yield* new Conflict({ id: row.id });
  }

  return { id: row.id, ...content, version: row.version };
});

const readDinner = Effect.fn(function* (
  date: string,
  row: DinnerRow | undefined,
): Effect.fn.Return<DinnerDay, Schema.SchemaError> {
  if (row === undefined) return { date, version: null, dinner: null };

  const { version, text, meal_id: mealId, meal_data: mealData, meal_version: mealVersion } = row;

  if (mealId !== null) {
    if (mealData === null || mealVersion === null) {
      return yield* Effect.die(new Error(`Dinner ${date} references a missing meal`));
    }

    const meal = yield* readMeal(mealId, mealData, mealVersion);

    return { date, version, dinner: { kind: "meal", meal } };
  }

  return { date, version, dinner: text === null ? null : { kind: "text", text } };
});

const makeDinnerStore = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const { notify } = yield* HouseholdChanges;
  const dinners = sql(dinnersTable);
  const meals = sql(mealsTable);

  const mealById = (id: string) => sql<MealRow>`
    SELECT id, data, version, previous_version FROM ${meals} WHERE id = ${id}
  `;

  const dinnerRows = (filter: Statement.Fragment) => sql<DinnerRow>`
    SELECT d.date, d.text, d.meal_id, d.version, d.previous_version,
           m.data AS meal_data, m.version AS meal_version
    FROM ${dinners} d LEFT JOIN ${meals} m ON m.id = d.meal_id
    ${filter}
  `;

  const listMeals = Effect.fn(function* () {
    const rows = yield* sql<MealRow>`
      SELECT id, data, version, previous_version FROM ${meals}
    `;

    const ordered = Arr.sortWith(rows, (row) => row.id, Order.String);

    return yield* Effect.forEach(ordered, (row) => readMeal(row.id, row.data, row.version));
  }, Effect.orDie);

  const getMeal = Effect.fn(
    function* (id: string) {
      const [row] = yield* mealById(id);

      if (row === undefined) return yield* new NotFound({ id });

      return yield* readMeal(row.id, row.data, row.version);
    },
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const persistMeal = Effect.fn(function* (statement: Statement.Statement<{ id: string }>) {
    const [written] = yield* statement;

    if (written !== undefined) yield* notify;

    return written;
  }, sql.withTransaction);

  const createMeal = Effect.fn(
    function* (id: string, details: MealDetails) {
      const content = mergeMealDetails(details);

      const data = yield* encodeMealData({
        ...content,
        writtenRecipeFields: suppliedRecipeFields(details),
      });

      const version = SecureRandom.uuidV4Unsafe();

      const written = yield* persistMeal(sql<{ id: string }>`
        INSERT INTO ${meals} (id, data, version) VALUES (${id}, ${data}, ${version})
        ON CONFLICT (id) DO NOTHING RETURNING id
      `);

      if (written !== undefined) return { id, ...content, version };

      const [current] = yield* mealById(id);

      if (current === undefined)
        return yield* Effect.die(new Error(`Meal ${id} could not be read after create`));

      return yield* replayMeal(current, details, null);
    },
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const writeMeal = Effect.fn(
    function* (id: string, details: MealDetails, expected: string) {
      const [current] = yield* mealById(id);

      if (current === undefined) return yield* new NotFound({ id });

      if (current.version !== expected) return yield* replayMeal(current, details, expected);

      const meal = yield* readMeal(id, current.data, current.version);
      const content = mergeMealDetails(details, meal);

      if (sameMealContent(meal, content)) return meal;

      const data = yield* encodeMealData({
        ...content,
        writtenRecipeFields: suppliedRecipeFields(details),
      });

      const version = SecureRandom.uuidV4Unsafe();

      const written = yield* persistMeal(sql<{ id: string }>`
        UPDATE ${meals} SET data = ${data}, previous_version = version, version = ${version}
        WHERE id = ${id} AND version = ${expected}
        RETURNING id
      `);

      if (written !== undefined) return { id, ...content, version };

      const [latest] = yield* mealById(id);

      if (latest === undefined) return yield* new NotFound({ id });

      return yield* replayMeal(latest, details, expected);
    },
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const listDinners = Effect.fn(
    function* (from: string, to: string) {
      const start = Temporal.PlainDate.from(from);
      const end = Temporal.PlainDate.from(to);
      const { days } = start.until(end);

      if (days < 1 || days > dinnerRangeLimit) {
        return yield* new InvalidDinnerRange({ maxDays: dinnerRangeLimit });
      }

      const rows = yield* dinnerRows(sql`WHERE d.date >= ${from} AND d.date < ${to}`);

      const byDate = new Map(rows.map((row) => [row.date, row]));

      const dates = Array.from({ length: days }, (_, offset) =>
        start.add({ days: offset }).toString(),
      );

      return yield* Effect.forEach(dates, (date) => readDinner(date, byDate.get(date)));
    },
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  const getDinner = Effect.fn(function* (date: string) {
    const [row] = yield* dinnerRows(sql`WHERE d.date = ${date}`);

    return yield* readDinner(date, row);
  }, Effect.orDie);

  /** Read the seven date slots, including references whose library entry is unavailable. */
  const readGroceriesWeek = Effect.fn(function* (dates: readonly [string, ...string[]]) {
    const [from] = dates;
    const through = dates.at(-1) ?? from;
    const rows = yield* dinnerRows(sql`WHERE d.date >= ${from} AND d.date <= ${through}`);
    const byDate = new Map(rows.map((row) => [row.date, row]));

    return yield* Effect.forEach(dates, (date) =>
      Effect.gen(function* () {
        const row = byDate.get(date);

        if (row && row.meal_id !== null && (row.meal_data === null || row.meal_version === null)) {
          return {
            date,
            version: row.version,
            dinner: { kind: "missingMeal", mealId: row.meal_id } as const,
          };
        }

        return yield* readDinner(date, row);
      }),
    );
  }, Effect.orDie);

  /** Keep planning rows, including absent dates, stable until the current write transaction ends. */
  const lockGroceriesPlan = sql.onDialectOrElse({
    pg: () => sql`LOCK TABLE ${dinners}, ${meals} IN SHARE MODE`.pipe(Effect.asVoid, Effect.orDie),
    orElse: () => Effect.void,
  });

  /** Match the weekly lock order before protecting the meal from deletion. */
  const mealForDinner = (id: string) =>
    sql.onDialectOrElse({
      pg: () =>
        sql`LOCK TABLE ${dinners} IN ROW EXCLUSIVE MODE`.pipe(
          Effect.andThen(
            sql<{ id: string }>`SELECT id FROM ${meals} WHERE id = ${id} FOR KEY SHARE`,
          ),
        ),
      orElse: () => mealById(id),
    });

  const setDinner = Effect.fn(
    function* (date: string, { dinner, version: expected }: DinnerWrite) {
      if (expected === null && dinner === null) {
        const current = yield* getDinner(date);

        if (current.version === null) return current;

        return yield* new Conflict({ id: date });
      }

      const text = dinner?.kind === "text" ? dinner.text : null;
      const mealId = dinner?.kind === "meal" ? dinner.mealId : null;
      const version = SecureRandom.uuidV4Unsafe();

      if (mealId !== null) {
        const [meal] = yield* mealForDinner(mealId);

        if (meal === undefined) return yield* new NotFound({ id: mealId });
      }

      const insert = sql`
      INSERT INTO ${dinners} (date, text, meal_id, version) VALUES (${date}, ${text}, ${mealId}, ${version})
      ON CONFLICT (date) DO NOTHING RETURNING date
    `;

      const update = sql`
      UPDATE ${dinners} SET text = ${text}, meal_id = ${mealId}, previous_version = version, version = ${version}
      WHERE date = ${date} AND version = ${expected}
        AND (text IS DISTINCT FROM ${text} OR meal_id IS DISTINCT FROM ${mealId})
      RETURNING date
    `;

      const [written] = yield* expected === null ? insert : update;

      const [current] = yield* dinnerRows(sql`WHERE d.date = ${date}`);

      if (written !== undefined) {
        yield* notify;

        return yield* readDinner(date, current);
      }

      if (
        current === undefined ||
        current.text !== text ||
        current.meal_id !== mealId ||
        !matchesWrite(current, expected)
      ) {
        return yield* new Conflict({ id: date });
      }

      return yield* readDinner(date, current);
    },
    sql.withTransaction,
    Effect.catchTags({ SqlError: Effect.die, SchemaError: Effect.die }),
  );

  return {
    getDinner,
    listDinners,
    setDinner,
    createMeal,
    getMeal,
    listMeals,
    writeMeal,
    readGroceriesWeek,
    lockGroceriesPlan,
  };
});

export class DinnerStore extends Context.Service<
  DinnerStore,
  Effect.Success<typeof makeDinnerStore>
>()("@fridgedoor/server/DinnerStore") {
  static readonly layer = Layer.effect(this, makeDinnerStore);
}
