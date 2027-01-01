import { Schema } from "effect";
import type { Entry } from "../benchmark/cases.ts";

const Word = Schema.Struct({
  text: Schema.String,
  line: Schema.Int,
  x0: Schema.Int,
  x1: Schema.Int,
  y0: Schema.Int,
  y1: Schema.Int,
  red: Schema.Finite,
});

export const decodePages = Schema.decodeSync(
  Schema.fromJsonString(
    Schema.Array(
      Schema.Struct({
        id: Schema.String,
        text: Schema.String,
        words: Schema.Array(Word),
      }),
    ),
  ),
);

type Token = typeof Word.Type;

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");

function dateAt(words: readonly Token[], i: number) {
  const first = words[i]!;
  const month = months.indexOf(first.text.toLowerCase()) + 1;
  const day = words[i + 1];
  const year = words[i + 2];

  if (/^\d{4}-\d{2}-\d{2}$/.test(first.text)) return { value: first.text, length: 1 };

  if (!month || day?.line !== first.line) return;

  const joined = day.text.includes(",") && !day.text.endsWith(",");
  const fields = joined ? day.text : day.text + " " + (year?.line === first.line ? year.text : "");
  const match = /^(\d{1,2}),?\s*(\d{4})$/.exec(fields);

  if (match?.[1] && match[2]) {
    return {
      value: [match[2], String(month).padStart(2, "0"), match[1].padStart(2, "0")].join("-"),
      length: joined ? 2 : 3,
    };
  }
}

function center(word: Token) {
  return (word.y0 + word.y1) / 2;
}

export interface Pair {
  readonly date: Token;
  readonly title: Token;
  readonly features: readonly number[];
}

/** Keep headings as distractors. No template IDs or ground-truth text are needed. */
export function candidates(words: readonly Token[]): Pair[] {
  const redMeansCanceled = /\bred events are cancell?ed\b/i.test(
    words.map((word) => word.text).join(" "),
  );

  const dates: Token[] = [];
  const titles: Token[] = [];
  const markers: Token[] = [];
  let phrase: Token | undefined;

  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    const date = dateAt(words, i);

    if (date) {
      i += date.length - 1;
      dates.push({ ...word, text: date.value, x1: words[i]!.x1 });
      phrase = undefined;
    } else if (/^cancell?ed$/i.test(word.text)) {
      markers.push(word);
      phrase = undefined;
    } else {
      if (
        phrase &&
        phrase.line === word.line &&
        word.x0 - phrase.x1 < 1.5 * (phrase.y1 - phrase.y0)
      ) {
        phrase = { ...phrase, text: phrase.text + " " + word.text, x1: word.x1 };
        titles.pop();
      } else {
        phrase = word;
      }

      titles.push(phrase);
    }
  }

  return dates.flatMap((date) =>
    titles.map((title) => {
      const unit = Math.max(1, date.y1 - date.y0);
      const dx = Math.abs(title.x0 - date.x0) / unit;
      const dy = (center(title) - center(date)) / unit;
      const sameLine = date.line === title.line;

      const markerDistance = Math.min(
        2,
        ...markers.map(
          (marker) =>
            Math.min(
              Math.abs(center(marker) - center(date)),
              Math.abs(center(marker) - center(title)),
            ) / unit,
        ),
      );

      const below = markers.some(
        (marker) =>
          Math.abs(marker.x0 - title.x0) < unit &&
          center(marker) > center(title) &&
          center(marker) - center(title) < 3 * unit,
      );

      return {
        date,
        title,
        features: [
          Number(sameLine),
          Math.min(dx / 10, 2),
          Math.min(Math.abs(dy) / 3, 2),
          Math.sign(dy),
          redMeansCanceled ? date.red : 0,
          redMeansCanceled ? title.red : 0,
          markerDistance,
          Number(below),
        ],
      };
    }),
  );
}

/** A hand-written comparison using the same evidence as the learned scorer. */
export function rules(pair: Pair) {
  const [sameLine, dx, dy, direction, dateRed, titleRed, markerDistance, below] = pair.features;

  if (markerDistance! < 1 || below || dateRed! > 0.5 || titleRed! > 0.5) return 0;

  if (sameLine) return 1;

  return dx! < 0.1 && dy! < 1 && direction! > 0 ? 0.9 : 0;
}

/** One assignment per physical date and title. Repeated dates are separate tokens. */
export function predict(pairs: readonly Pair[], score: (pair: Pair) => number) {
  const used = new Set<Token>();
  const events: Entry[] = [];

  const ranked = pairs
    .map((pair) => ({ pair, score: score(pair) }))
    .sort((a, b) => b.score - a.score);

  for (const {
    pair: { date, title },
    score,
  } of ranked) {
    if (score < 0.5) break;

    if (used.has(date) || used.has(title)) continue;

    used.add(date);
    used.add(title);
    events.push({ date: date.text, title: title.text });
  }

  return events;
}
