import { expect, it } from "vitest";
import { examples, expected } from "../benchmark/cases.ts";
import { decodePredictions, evaluate, missingFields } from "../benchmark/score.ts";
import { hardSchedules, schedules, splits } from "./schedules.ts";

it("reproduces distinct schedules and reserves two layouts for the final test", () => {
  const train = schedules("train");
  const validation = schedules("validation");
  const test = schedules("test");
  const all = [...train, ...validation, ...test];

  expect([train.length, validation.length, test.length]).toEqual([800, 100, 100]);
  expect(schedules("validation")).toEqual(validation);
  expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
  const contents = new Set(all.map((item) => JSON.stringify(item.rows)));

  expect(contents.size).toBe(all.length);
  expect(examples.some((item) => contents.has(JSON.stringify(item.rows)))).toBe(false);

  const seen = new Set(train.map((item) => item.layout));

  expect(new Set(validation.map((item) => item.layout))).toEqual(seen);
  expect(new Set(test.map((item) => item.layout)).size).toBe(2);
  expect(test.some((item) => seen.has(item.layout))).toBe(false);
});

it("keeps printed dates, cancellations and all-day targets consistent", () => {
  for (const split of splits) {
    const corpus = schedules(split);

    expect(new Set(corpus.map((item) => item.cue))).toEqual(new Set(["none", "label", "ink"]));
    expect(
      corpus.some(({ rows }) => new Set(rows.map((entry) => entry.date)).size < rows.length),
    ).toBe(true);

    for (const item of corpus) {
      const active = expected(item);

      expect(active).toHaveLength(item.rows.length - (item.cue === "none" ? 0 : 1));
      expect(
        item.printedDates.map((date) =>
          new Date(date + (date.includes(",") ? " UTC" : "")).toISOString().slice(0, 10),
        ),
      ).toEqual(item.rows.map((entry) => entry.date));

      const transcript = item.rows
        .map((row, index) => item.printedDates[index] + " " + row.title)
        .join("\n");

      expect(missingFields(item.rows, transcript, item.printedDates)).toEqual([]);
    }
  }
});

it("scores a complete split and rejects predictions from the wrong split", () => {
  const validation = schedules("validation");
  const answers = Object.fromEntries(validation.map((item) => [item.id, expected(item)]));
  const json = JSON.stringify(answers);

  expect(evaluate(decodePredictions(json, validation), validation).summary).toMatchObject({
    exact: 100,
    missed: 0,
    extra: 0,
  });
  expect(() => decodePredictions(json, schedules("test"))).toThrow();
});

it("balances ten layouts without reusing any original schedule", () => {
  const expanded = schedules("expanded");
  const layouts = Object.groupBy(expanded, (item) => item.layout);
  const rows = new Set(expanded.map((item) => JSON.stringify(item.rows)));

  expect(expanded).toHaveLength(10000);
  expect(rows.size).toBe(expanded.length);
  expect(new Set(expanded.map((item) => item.id)).size).toBe(expanded.length);
  expect(Object.values(layouts).map((group) => group.length)).toEqual(Array(10).fill(1000));
  expect(
    splits.flatMap((split) => schedules(split)).some((item) => rows.has(JSON.stringify(item.rows))),
  ).toBe(false);
});

it("keeps the hard challenge vocabulary separate and preserves shared dates", () => {
  const train = hardSchedules("train");
  const challenge = hardSchedules("challenge");
  const titles = new Set(train.flatMap((item) => item.rows.map((row) => row.title)));
  expect(train).toHaveLength(10000);
  expect(challenge).toHaveLength(100);
  expect(titles.size).toBe(512);
  expect(challenge.some((item) => item.rows.some((row) => titles.has(row.title)))).toBe(false);
  expect(new Set(train.map((item) => item.cue))).toEqual(
    new Set(["none", "ink", "label", "highlight", "strike"]),
  );
  expect(train.some((item) => item.rows.length === 20)).toBe(true);
  expect(train.some((item) => item.printedDates.includes(""))).toBe(true);
  expect(train.some((item) => item.canceledRows?.length === 4)).toBe(true);
  expect(
    [...train, ...challenge].every((item) =>
      item.rows.every(
        (row, i) => item.printedDates[i] !== "" || (i > 0 && row.date === item.rows[i - 1]?.date),
      ),
    ),
  ).toBe(true);

  for (const item of challenge) {
    const canceled = new Set(item.canceledRows);
    expect(expected(item)).toEqual(item.rows.filter((_, i) => !canceled.has(i)));
    expect(canceled.size).toBe(item.canceledRows?.length);
    expect(item.rows.every((row) => row.date.slice(0, 7) === item.rows[0]!.date.slice(0, 7))).toBe(
      true,
    );
  }
});
