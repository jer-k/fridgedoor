import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { createWorker, OEM, PSM } from "tesseract.js";
import type { Entry } from "../benchmark/cases.ts";

const inputs = Schema.decodeSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        image: Schema.String,
      }),
    ),
  ),
);

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

const weekdays = "sun mon tue wed thu fri sat".split(" ");

const datePattern =
  /(?<![\w/])(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*[,.]?\s+)?(?:(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d\d))?|(\d{1,2})\/(\d{1,2})(?:\/(20\d\d|\d\d))?)(?![\w/])/gi;

/** Conservative baseline for one English date and one title on the same line. */
export function parseTranscript(text: string) {
  const years = new Set(text.match(/\b20\d\d\b/g));
  const sharedYear = years.size === 1 ? [...years][0] : undefined;
  const rows: Entry[] = [];

  for (const line of text.split("\n")) {
    const matches = [...line.matchAll(datePattern)];
    const match = matches[0];

    if (!match || matches.length !== 1 || /\bcancell?ed\b/i.test(line)) continue;
    const [, weekday, name, dayText, fullYear, monthText, numericDay, numericYear] = match;
    const yearText = fullYear ?? numericYear ?? sharedYear;

    if (!yearText) continue;
    const year = Number(yearText) + (yearText.length === 2 ? 2000 : 0);
    const month = name ? months.indexOf(name.toLowerCase()) : Number(monthText) - 1;
    const day = Number(dayText ?? numericDay);
    const date = new Date(Date.UTC(year, month, day));

    if (
      month !== date.getUTCMonth() ||
      day !== date.getUTCDate() ||
      (weekday && weekdays[date.getUTCDay()] !== weekday.toLowerCase())
    )
      continue;

    const before = line
      .slice(0, match.index)
      .replace(/^\s*\d+[.)]\s*/, "")
      .trim();

    const after = line.slice(match.index + match[0].length).trim();

    const title = (before || after)
      .replace(/^[|–—\s-]+|[|–—\s-]+$/g, "")
      .replace(/\s+\d{1,2}:\d\d\s*(?:am|pm)?$/i, "")
      .trim();

    if (/[a-z]/i.test(title)) rows.push({ date: date.toISOString().slice(0, 10), title });
  }

  return rows;
}

export async function recognize(directory: URL) {
  const images = inputs(await readFile(new URL("inputs.json", directory), "utf8"));

  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
    cachePath: fileURLToPath(new URL("../pdf/", directory)),
  });

  const transcripts: Record<string, string> = {};

  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN });

    for (const input of images) {
      const image = await readFile(new URL(input.image, directory));
      const { data } = await worker.recognize(image);
      transcripts[input.id] = data.text;
    }
  } finally {
    await worker.terminate();
  }

  await writeFile(new URL("ocr-raw.json", directory), JSON.stringify(transcripts, null, 2));

  return Object.fromEntries(
    Object.entries(transcripts).map(([id, text]) => [id, parseTranscript(text)]),
  );
}
