import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Schema } from "effect";
import { parseRows } from "../benchmark/score.ts";
import { loadCases, report } from "./benchmark.ts";
import { recognize } from "./ocr.ts";

const [mode, split = "dev", path] = process.argv.slice(2);

if (split !== "dev" && split !== "test") throw new Error("Choose dev or test");

const root = new URL("../../", import.meta.url);

const output = new URL("build/real/" + split + "/", root);

const python = fileURLToPath(new URL("build/smol-env/bin/python", root));

const decodeRaw = Schema.decodeSync(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.String)),
);

async function predict() {
  if (mode === "ocr")
    return { name: "ocr", json: JSON.stringify(await recognize(output), null, 2) };

  if ((mode === "smol" || mode === "base") && path) {
    const adapter = resolve(path);

    if (mode === "base" && path !== "256m" && path !== "500m")
      throw new Error("Choose 256m or 500m");
    const args = mode === "base" ? ["--base", path] : [adapter];
    execFileSync(python, ["-Bu", "test/smolvlm/real.py", split, ...args], {
      cwd: root,
      stdio: "inherit",
    });

    const name =
      mode === "base"
        ? "smol-base-" + path
        : basename(resolve(adapter, "..")) + "-" + basename(adapter, ".safetensors");

    const raw = decodeRaw(await readFile(new URL(name + "-raw.json", output), "utf8"));

    const predictions = Object.fromEntries(
      Object.entries(raw).map(([id, text]) => [id, parseRows(text)]),
    );

    return { name, json: JSON.stringify(predictions, null, 2) };
  }

  if (mode === "score" && path)
    return {
      name: basename(path, ".json").replace(/-predictions$/, ""),
      json: await readFile(path, "utf8"),
    };
  throw new Error(
    "Use prepare, ocr, base <split> <256m|500m>, smol <split> <adapter.safetensors>, or score <split> <predictions.json>",
  );
}

if (mode === "prepare") {
  execFileSync(python, ["-B", "test/real/prepare.py", split], { cwd: root, stdio: "inherit" });
} else {
  const { name, json } = await predict();

  if (!/^[a-zA-Z0-9_.-]+$/.test(name)) throw new Error("Use a simple filename");
  const result = report(await loadCases(split), json);
  await mkdir(output, { recursive: true });

  if (mode !== "score") await writeFile(new URL(name + "-predictions.json", output), json);
  await writeFile(new URL(name + "-report.json", output), JSON.stringify(result, null, 2));
  console.table(result.categories);
  console.table([{ name, split, ...result.summary }]);
}
