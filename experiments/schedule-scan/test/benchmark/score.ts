import { Schema } from "effect";
import { examples, expected, type Entry, type Example } from "./cases.ts";

const predictionFile = Schema.fromJsonString(
  Schema.Record(
    Schema.String,
    Schema.Array(Schema.Struct({ date: Schema.String, title: Schema.String })),
  ),
);

export function decodePredictions(json: string, corpus = examples) {
  const predictions = Schema.decodeSync(predictionFile)(json);

  if (
    Object.keys(predictions).length !== corpus.length ||
    corpus.some(({ id }) => !Object.hasOwn(predictions, id))
  ) {
    throw new Error("Provide exactly one array per case ID. Use [] for a skipped case.");
  }

  return predictions;
}

/** The baseline accepts one ISO date and title per line, with an optional explicit cancellation. */
export function parseRows(text: string) {
  const entries: Entry[] = [];

  for (const line of text.split("\n")) {
    const match = /^(\d{4}-\d{2}-\d{2})\s+(.+)$/.exec(line.trim());

    if (match?.[1] && match[2] && !/\bcancell?ed\b|\d{4}-\d{2}-\d{2}/i.test(match[2])) {
      entries.push({ date: match[1], title: match[2] });
    }
  }

  return entries;
}

function normalize(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/** Check visible fields, including canceled events, independently of reading order. */
export function missingFields(
  rows: readonly Entry[],
  text: string,
  printedDates?: readonly string[],
) {
  let remaining = " " + normalize(text) + " ";
  const missing: string[] = [];

  for (const [index, row] of rows.entries()) {
    for (const field of [printedDates?.[index] ?? row.date, row.title]) {
      const token = " " + normalize(field) + " ";

      if (remaining.includes(token)) remaining = remaining.replace(token, " ");
      else missing.push(field);
    }
  }

  return missing;
}

/** Flag indistinguishable inputs with incompatible labels for text-only models. */
export function diagnose(scans: ReadonlyArray<{ example: Example; text: string }>) {
  return scans.map(({ example, text }) => ({
    id: example.id,
    missingFields: missingFields(example.rows, text, example.printedDates),
    sameTextDifferentEvents: scans.flatMap((other) =>
      text === other.text && !compare(expected(example), expected(other.example)).exact
        ? [other.example.id]
        : [],
    ),
  }));
}

/** Match entire events once. A wrong pairing incurs both a miss and an extra. */
export function compare(truth: readonly Entry[], predicted: readonly Entry[]) {
  const missed = [...truth];
  const extra: Entry[] = [];

  for (const candidate of predicted) {
    const index = missed.findIndex(
      (row) => row.date === candidate.date && normalize(row.title) === normalize(candidate.title),
    );

    if (index === -1) extra.push(candidate);
    else missed.splice(index, 1);
  }

  const hits = truth.length - missed.length;

  return { hits, missed, extra, exact: !missed.length && !extra.length };
}

export function evaluate(predictions: ReturnType<typeof decodePredictions>, corpus = examples) {
  let hits = 0;
  let missed = 0;
  let extra = 0;
  let exact = 0;

  const cases = corpus.map((example) => {
    const entries = predictions[example.id];

    if (!entries) throw new Error("Missing predictions for " + example.id);

    const result = compare(expected(example), entries);

    hits += result.hits;
    missed += result.missed.length;
    extra += result.extra.length;

    if (result.exact) exact++;

    return { id: example.id, ...result };
  });

  return { summary: { hits, missed, extra, exact, schedules: corpus.length }, cases };
}
