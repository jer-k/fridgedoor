import { readFile } from "node:fs/promises";
import { Schema } from "effect";
import { compare, decodePredictions, evaluate } from "../benchmark/score.ts";

const corpus = Schema.decodeSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        category: Schema.String,
        split: Schema.String,
        url: Schema.String,
        page: Schema.Int,
        sha256: Schema.String,
        scope: Schema.String,
        rows: Schema.Array(Schema.Struct({ date: Schema.String, title: Schema.String })),
      }),
    ),
  ),
);

export async function loadCases(split: "dev" | "test") {
  const pages = corpus(await readFile(new URL(split + ".json", import.meta.url), "utf8"));

  return pages.map((page) => ({ ...page, cue: "none" as const }));
}

type Pages = Awaited<ReturnType<typeof loadCases>>;

/** Count date and title overlap separately so a shifted row is distinguishable from unreadable text. */
export function report(pages: Pages, json: string) {
  const predictions = decodePredictions(json, pages);
  const result = evaluate(predictions, pages);

  const cases = result.cases.map((item, i) => {
    const page = pages[i];
    const entries = predictions[item.id];

    if (!page || !entries) throw new Error("Missing page " + item.id);

    const dates = compare(
      page.rows.map(({ date }) => ({ date, title: "" })),
      entries.map(({ date }) => ({ date, title: "" })),
    );

    const titles = compare(
      page.rows.map(({ title }) => ({ date: "", title })),
      entries.map(({ title }) => ({ date: "", title })),
    );

    const unique = new Set(
      entries.map(({ date, title }) =>
        JSON.stringify([date, title.trim().toLowerCase().replace(/\s+/g, " ")]),
      ),
    );

    const invalidDates = entries.filter(({ date }) => {
      const value = new Date(date);

      return !Number.isFinite(value.getTime()) || value.toISOString().slice(0, 10) !== date;
    });

    return {
      ...item,
      duplicates: entries.length - unique.size,
      invalidDates: invalidDates.length,
      category: page.category,
      url: page.url,
      page: page.page,
      scope: page.scope,
      dateHits: dates.hits,
      titleHits: titles.hits,
    };
  });

  const categories = [...new Set(pages.map((page) => page.category))].map((category) => ({
    category,
    ...evaluate(
      predictions,
      pages.filter((page) => page.category === category),
    ).summary,
  }));

  return {
    summary: {
      ...result.summary,
      duplicates: cases.reduce((sum, item) => sum + item.duplicates, 0),
      invalidDates: cases.reduce((sum, item) => sum + item.invalidDates, 0),
      dateHits: cases.reduce((sum, item) => sum + item.dateHits, 0),
      titleHits: cases.reduce((sum, item) => sum + item.titleHits, 0),
    },
    categories,
    cases,
  };
}
