import { readFile, writeFile } from "node:fs/promises";
import { Schema } from "effect";
import { evaluate, parseRows } from "../benchmark/score.ts";
import { schedules, type Split } from "../dataset/schedules.ts";
import { decodeLabel, trainingSamples } from "./labels.ts";
import { probability, train } from "./network.ts";
import { candidates, decodePages, predict, rules, type Pair } from "./pairs.ts";

const root = new URL("../../build/training/", import.meta.url);

const split = process.argv[2] === "test" ? "test" : "validation";

const corpus = schedules(split);

const prefix = split === "test" ? "test-" : "";

async function pages(split: Split) {
  const scans = decodePages(await readFile(new URL(split + ".json", root), "utf8"));
  const ids = schedules(split).map((item) => item.id);

  if (scans.length !== ids.length || scans.some((scan, i) => scan.id !== ids[i]))
    throw new Error("Rebuild OCR inputs with pnpm scan:collect");

  return scans.map((scan) => ({ id: scan.id, text: scan.text, pairs: candidates(scan.words) }));
}

const inputs = await pages(split);

async function report(name: string, score?: (pair: Pair) => number) {
  const predictions = Object.fromEntries(
    inputs.map((input) => [input.id, score ? predict(input.pairs, score) : parseRows(input.text)]),
  );

  const result = evaluate(predictions, corpus);

  await writeFile(
    new URL(prefix + name + "-predictions.json", root),
    JSON.stringify(predictions, null, 2),
  );

  return { name, ...result.summary };
}

const results = [await report("lines"), await report("rules", rules)];

if (split === "test") {
  const decode = Schema.decodeSync(
    Schema.fromJsonString(
      Schema.Struct({
        bias: Schema.Finite,
        hidden: Schema.Array(
          Schema.Struct({
            bias: Schema.Finite,
            output: Schema.Finite,
            weights: Schema.Array(Schema.Finite),
          }),
        ),
      }),
    ),
  );

  const model = decode(await readFile(new URL("mlp-100.json", root), "utf8"));

  results.push(await report("mlp-100", (pair) => probability(model, pair.features)));
} else {
  const manifest = await readFile(new URL("../dataset/train.jsonl", root), "utf8");

  const labels = manifest
    .trim()
    .split("\n")
    .map((line) => decodeLabel(line));

  const training = (await pages("train")).map(({ id, pairs }, index) => {
    const label = labels[index];

    if (label?.id !== id) throw new Error("Training label mismatch at " + id);

    return trainingSamples(label, pairs);
  });

  for (const count of [100, 400, 800]) {
    const samples = training.slice(0, count).flat();
    const name = "mlp-" + count;
    const start = performance.now();
    const model = train(samples);

    console.log(
      name,
      samples.length,
      "pairs",
      samples.filter((s) => s.active).length,
      "active",
      Math.round(performance.now() - start),
      "ms",
    );
    await writeFile(new URL(name + ".json", root), JSON.stringify(model));
    results.push(await report(name, (pair) => probability(model, pair.features)));
  }
}

await writeFile(new URL(prefix + "results.json", root), JSON.stringify(results, null, 2));

console.table(results);
