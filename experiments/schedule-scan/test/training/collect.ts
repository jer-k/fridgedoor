import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { webkit, type Page } from "@playwright/test";
import { createWorker, OEM, PSM, type Worker } from "tesseract.js";
import { schedules } from "../dataset/schedules.ts";

const output = new URL("../../build/training/", import.meta.url);

const dataset = new URL("../../build/dataset/", import.meta.url);

/** Reproduce the playground's 1024px JPEG input. Keep the pixels for ink sampling. */
async function prepare(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();

  const scale = Math.min(1, 1024 / Math.max(image.width, image.height));

  const canvas =
    document.querySelector("canvas") ?? document.body.appendChild(document.createElement("canvas"));

  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);

  const context = canvas.getContext("2d");

  if (!context) throw new Error("Missing canvas");

  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL("image/jpeg", 0.92);
}

async function recognize(reader: Worker, page: Page, image: Buffer) {
  const jpeg = await page.evaluate(prepare, "data:image/jpeg;base64," + image.toString("base64"));
  const { data } = await reader.recognize(jpeg, {}, { blocks: true, text: true });
  const lines = (data.blocks ?? []).flatMap((block) => block.paragraphs.flatMap((p) => p.lines));

  const words = lines.flatMap((line, index) =>
    line.words.map((word) => ({ line: index, text: word.text, ...word.bbox })),
  );

  const tokens = await page.evaluate((items) => {
    const context = document.querySelector("canvas")?.getContext("2d");

    if (!context) throw new Error("Missing pixels");

    return items.map((word) => {
      const { x0, y0, x1, y1 } = word;
      const pixels = context.getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0)).data;
      let red = 0;
      let ink = 0;

      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i]!;
        const g = pixels[i + 1]!;
        const b = pixels[i + 2]!;

        if (g < 150) {
          ink++;

          if (r > g + 55 && r > b + 55) red++;
        }
      }

      return { ...word, red: red / Math.max(1, ink) };
    });
  }, words);

  return { text: data.text, words: tokens };
}

await mkdir(output, { recursive: true });

const splits =
  process.argv[2] === "test" ? (["test"] as const) : (["validation", "train"] as const);

const browser = await webkit.launch();

const readers: Worker[] = [];

try {
  for (let i = 0; i < 3; i++) {
    const reader = await createWorker("eng", OEM.LSTM_ONLY, {
      langPath: "https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int",
      cachePath: fileURLToPath(output),
    });

    readers.push(reader);
    await reader.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_COLUMN });
  }

  const pages = await Promise.all(readers.map(() => browser.newPage()));

  for (const split of splits) {
    const ids = schedules(split).map((item) => item.id);
    const results = [];

    for (let i = 0; i < ids.length; i += readers.length) {
      const batch = await Promise.all(
        ids.slice(i, i + readers.length).map(async (id, index) => {
          const image = await readFile(new URL(split + "/" + id + ".jpg", dataset));

          return { id, ...(await recognize(readers[index]!, pages[index]!, image)) };
        }),
      );

      results.push(...batch);

      if (results.length % 150 === 0) console.log(split, results.length);
    }

    await writeFile(new URL(split + ".json", output), JSON.stringify(results));
    console.log(split, results.length, "images complete");
  }
} finally {
  await Promise.all(readers.map((reader) => reader.terminate()));
  await browser.close();
}
