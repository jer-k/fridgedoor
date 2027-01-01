import { expect, it } from "vitest";
import { examples, expected } from "./cases.ts";
import {
  compare,
  decodePredictions,
  diagnose,
  evaluate,
  missingFields,
  parseRows,
} from "./score.ts";

it("keeps two events on one day and excludes explicit cancellations", () => {
  expect(
    parseRows("Community calendar\n2027-01-05 Fair\n2027-01-05 Band\n2027-01-06 Trip CANCELED"),
  ).toEqual([
    { date: "2027-01-05", title: "Fair" },
    { date: "2027-01-05", title: "Band" },
  ]);
});

it("abstains when two dates share a line without a title", () => {
  expect(parseRows("2027-09-08 2027-09-15\nTeam photos Home game")).toEqual([]);
});

it("penalizes duplicates and shifted titles, ignoring only case, spacing and row order", () => {
  const first = { date: "2027-01-05", title: "Book fair" };
  const second = { date: "2027-01-06", title: "Band" };

  expect(compare([first, second], [second, { ...first, title: "BOOK   Fair" }]).exact).toBe(true);
  expect(compare([first, second], [first, first])).toEqual({
    hits: 1,
    missed: [second],
    extra: [first],
    exact: false,
  });
  expect(
    compare(
      [first, second],
      [
        { ...first, title: second.title },
        { ...second, title: first.title },
      ],
    ).hits,
  ).toBe(0);
});

it("requires all case IDs and counts a blank output as misses", () => {
  expect(() => decodePredictions("{}")).toThrow();
  expect(() => decodePredictions('{"01":[{"date":3}]}')).toThrow();

  const labels = Object.fromEntries(examples.map((example) => [example.id, expected(example)]));
  const perfect = evaluate(decodePredictions(JSON.stringify(labels)));

  expect(perfect.summary).toEqual({ hits: 17, missed: 0, extra: 0, exact: 6, schedules: 6 });
  expect(evaluate({ ...labels, "01": [] }).summary.missed).toBe(3);
});

it("requires different predictions for the matched pair even with identical text", () => {
  const [a, b] = examples.filter((example) => example.cue === "ink");

  if (!a || !b) throw new Error("Missing matched pair");

  expect(a.rows).toEqual(b.rows);

  const diagnostics = diagnose([
    { example: a, text: "same" },
    { example: b, text: "same" },
  ]);

  expect(diagnostics[0]?.sameTextDifferentEvents).toEqual([b.id]);
  expect(compare(expected(a), expected(b))).toMatchObject({ hits: 1, exact: false });
});

it("checks field coverage independently of pairing and counts repeated dates", () => {
  const rows = [
    { date: "2027-01-05", title: "Fair" },
    { date: "2027-01-05", title: "Band" },
  ];

  expect(missingFields(rows, "2027-01-05 2027-01-05\nFair Band")).toEqual([]);
  expect(missingFields(rows, "2027-01-05 Fair Bandstand")).toEqual(["2027-01-05", "Band"]);
});
