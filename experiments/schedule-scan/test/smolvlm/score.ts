import { readFile, writeFile } from "node:fs/promises";
import { Schema } from "effect";
import { decodePredictions, evaluate, parseRows } from "../benchmark/score.ts";
import { hardSchedules, schedules } from "../dataset/schedules.ts";

const variant = process.argv[2];

const directories = new Map([
  ["expanded", "smol-lora-10k"],
  ["tiled", "smol-lora-10k-1024"],
  ["mixed", "smol-lora-20k-1024"],
  ["documents", "smol-lora-30k-1024"],
  ["dense", "smol-lora-40k-1024"],
  ["phone-500m", "smol-lora-500m-40k-512"],
]);

const directory = directories.get(variant ?? "");

const root = new URL("../../build/" + (directory ?? "smol-lora") + "/", import.meta.url);

const decodeOutputs = Schema.decodeSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

const inputs = process.argv.slice(directory ? 3 : 2);

if (!inputs.length) throw new Error("Pass one or more run names such as base epoch-1");

const corpus = inputs[0]?.startsWith("challenge-")
  ? hardSchedules("challenge")
  : schedules(inputs[0]?.startsWith("test-") ? "test" : "validation");

const scores = [];

for (const name of inputs) {
  if (
    !/^(base|epoch-\d+|reloaded|test-base|test-reloaded|challenge-base|challenge-reloaded)$/.test(
      name,
    )
  )
    throw new Error("Unknown run " + name);

  const raw = decodeOutputs(await readFile(new URL(name + ".json", root), "utf8"));

  const rows = Object.fromEntries(Object.entries(raw).map(([id, text]) => [id, parseRows(text)]));

  const json = JSON.stringify(rows, null, 2);
  const result = evaluate(decodePredictions(json, corpus), corpus);

  await writeFile(new URL(name + "-predictions.json", root), json);
  await writeFile(new URL(name + "-report.json", root), JSON.stringify(result, null, 2));
  scores.push({ name, ...result.summary });
}

console.table(scores);
