import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { webkit, type Page } from "@playwright/test";
import { schedules, splits } from "../dataset/schedules.ts";
import { examples, render } from "./cases.ts";
import { decodePredictions, diagnose, evaluate, parseRows } from "./score.ts";

const scoring = process.argv[2] === "score";

const requested = process.argv[scoring ? 4 : 3];

const split = splits.find((value) => value === requested);

if (requested && !split) throw new Error("Expected train, validation or test");

const corpus = split ? schedules(split) : examples;

const output = new URL("../../build/benchmark/" + (split ? split + "/" : ""), import.meta.url);

const dist = new URL("../../dist/", import.meta.url);

const origin = "https://local.test/schedule-scan/";

async function scan(page: Page, button: string, next: string) {
  await page.getByRole("button", { name: button }).click();

  const error = page.getByRole("alert");

  await page.getByRole("button", { name: next }).or(error).waitFor();

  if (await error.isVisible()) throw new Error(await error.innerText());

  return (await page.locator("dd").first().innerText()) === "0"
    ? ""
    : page.locator("pre").innerText();
}

async function benchmark() {
  const browser = await webkit.launch();

  try {
    const page = await browser.newPage();

    await page.route(origin + "**", (route) => {
      const path = route.request().url().slice(origin.length);

      if (path && !/^assets\/[\w.-]+$/.test(path)) return route.abort();

      return route.fulfill({ path: fileURLToPath(new URL(path || "index.html", dist)) });
    });
    await page.goto(origin);
    await mkdir(output, { recursive: true });

    const transcripts = [];

    for (const example of corpus) {
      const picker = page.getByLabel("Choose image");

      if (split) {
        const image = new URL(`../../build/dataset/${split}/${example.id}.jpg`, import.meta.url);

        await picker.setInputFiles(fileURLToPath(image));
      } else {
        const name = example.id + ".png";
        const buffer = Buffer.from(await page.evaluate(render, example), "base64");

        await writeFile(new URL(name, output), buffer);
        await picker.setInputFiles({ name, mimeType: "image/png", buffer });
      }

      await page.getByText("Your photo", { exact: true }).waitFor();

      const column = await scan(page, "Scan schedule", "Retry as one block");
      const block = await scan(page, "Retry as one block", "Retry as one column");

      transcripts.push({ example, column, block });
      await page.getByRole("button", { name: "Use sample" }).click();
      await page.getByText("Sample schedule", { exact: true }).waitFor();
    }

    const raw = transcripts.map(({ example, column, block }) => ({
      id: example.id,
      column,
      block,
    }));

    await writeFile(new URL("transcripts.json", output), JSON.stringify(raw, null, 2));

    for (const layout of ["column", "block"] as const) {
      const predictions = Object.fromEntries(raw.map((row) => [row.id, parseRows(row[layout])]));

      const diagnostics = diagnose(
        transcripts.map((row) => ({ example: row.example, text: row[layout] })),
      );

      const result = evaluate(predictions, corpus);

      console.log(layout, result.summary);

      if (!split) console.table(diagnostics);
      await writeFile(
        new URL(layout + "-predictions.json", output),
        JSON.stringify(predictions, null, 2),
      );
      await writeFile(
        new URL(layout + ".json", output),
        JSON.stringify({ diagnostics, ...result }, null, 2),
      );
    }

    console.log(fileURLToPath(output));
  } finally {
    await browser.close();
  }
}

if (scoring) {
  const file = process.argv[3];

  if (!file) throw new Error("Usage: pnpm scan:score predictions.json");

  const predictions = decodePredictions(await readFile(file, "utf8"), corpus);

  console.log(JSON.stringify(evaluate(predictions, corpus), null, 2));
} else {
  await benchmark();
}
