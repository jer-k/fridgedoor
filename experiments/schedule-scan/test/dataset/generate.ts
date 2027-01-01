import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { webkit } from "@playwright/test";
import { expected } from "../benchmark/cases.ts";
import { renderSchedule } from "./render.ts";
import { hardSchedules, schedules, splits } from "./schedules.ts";

const variant = process.argv[2];

const hard = variant === "hard";

const expanded = variant === "expanded";

const directory = hard ? "dataset-hard" : expanded ? "dataset-10k" : "dataset";

if (variant && !hard && !expanded) throw new Error("Expected expanded or hard");

const root = new URL("../../build/" + directory + "/", import.meta.url);

const browser = await webkit.launch();

try {
  const pages = await Promise.all(
    Array.from({ length: expanded || hard ? 4 : 1 }, () => browser.newPage()),
  );

  const selected = hard
    ? (["challenge", "train"] as const)
    : expanded
      ? (["train"] as const)
      : splits;

  for (const split of selected) {
    const manifest = [];
    let bytes = 0;
    let events = 0;

    await mkdir(new URL(split + "/", root), { recursive: true });

    const items =
      split === "challenge" || (hard && split === "train")
        ? hardSchedules(split)
        : schedules(expanded ? "expanded" : split);

    for (let i = 0; i < items.length; i += pages.length) {
      const batch = await Promise.all(
        items.slice(i, i + pages.length).map(async (schedule, index) => {
          const { jpeg, width, height, regions } = await pages[index]!.evaluate(
            renderSchedule,
            schedule,
          );

          const image = split + "/" + schedule.id + ".jpg";
          const buffer = Buffer.from(jpeg, "base64");
          const active = expected(schedule);

          await writeFile(new URL(image, root), buffer);
          bytes += buffer.byteLength;
          events += active.length;

          return JSON.stringify({
            id: schedule.id,
            image,
            width,
            height,
            layout: schedule.layout,
            cue: schedule.cue,
            rows: schedule.rows,
            regions,
            events: active,
          });
        }),
      );

      manifest.push(...batch);

      if (manifest.length % 1000 === 0) console.log(split, manifest.length, "images");
    }

    await writeFile(new URL(split + ".jsonl", root), manifest.join("\n") + "\n");
    console.log(split, { images: manifest.length, events, bytes });
  }

  console.log(fileURLToPath(root));
} finally {
  await browser.close();
}
