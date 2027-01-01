import { expect, it } from "vitest";
import { trainingSamples } from "./labels.ts";
import { probability, train } from "./network.ts";
import { candidates, predict, rules } from "./pairs.ts";

function word(text: string, line: number, x0: number, y0: number, red = 0) {
  return { text, line, x0, y0, x1: x0 + 45, y1: y0 + 20, red };
}

it("keeps repeated dates separate and reads a joined day and year", () => {
  const pairs = candidates([
    word("May", 0, 10, 50),
    word("3,2027", 0, 60, 50),
    word("Field", 0, 180, 50),
    word("trip", 0, 235, 50),
    word("2027-05-03", 1, 10, 110),
    word("Concert", 1, 180, 110),
  ]);

  expect(predict(pairs, rules)).toEqual([
    { date: "2027-05-03", title: "Field trip" },
    { date: "2027-05-03", title: "Concert" },
  ]);
  expect(predict(pairs, () => 1)).toHaveLength(2);
});

it("uses the color legend and associates a detached cancellation marker by position", () => {
  const red = [word("2027-01-11", 1, 10, 100, 1), word("Practice", 1, 140, 100, 1)];
  const legend = "Red events are canceled".split(" ").map((text, i) => word(text, 0, i * 50, 0));

  expect(predict(candidates(red), rules)).toHaveLength(1);
  expect(predict(candidates([...legend, ...red]), rules)).toEqual([]);
  expect(predict(candidates([...red, word("CANCELED", 2, 350, 105)]), rules)).toEqual([]);
});

it("labels by physical region even if the same date appears in a canceled row", () => {
  const pairs = candidates([
    word("2027-01-10", 0, 10, 100),
    word("Music", 0, 200, 100),
    word("2027-01-10", 1, 10, 180),
    word("Play", 1, 200, 180),
  ]);

  const regions = [200, 360].map((top, i) => ({
    date: { top, bottom: top + 40, left: 20, right: 110 },
    title: { top, bottom: top + 40, left: 400, right: 490 },
    canceled: i === 1,
  }));

  const samples = trainingSamples({ id: "train", width: 2048, height: 1200, regions }, pairs);

  expect(samples.map((s) => s.active)).toEqual([true, false, false, false]);
});

it("learns a reproducible nonlinear classifier without mutating its input", () => {
  const samples = Array.from({ length: 200 }, (_, i) => ({
    features: [i % 2, Math.floor(i / 2) % 2],
    active: i % 4 === 1 || i % 4 === 2,
  }));

  const model = train(samples);

  expect(train(samples)).toEqual(model);
  expect(samples.slice(0, 4).map((s) => probability(model, s.features) > 0.5)).toEqual([
    false,
    true,
    true,
    false,
  ]);
});
