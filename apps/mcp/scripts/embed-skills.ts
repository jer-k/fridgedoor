import { readdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../skills/", import.meta.url);

const names = (await readdir(root, { withFileTypes: true }))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const entries = await Promise.all(
  names.map(async (name) => [name, await readFile(new URL(`${name}/SKILL.md`, root), "utf8")]),
);

const source = JSON.stringify(Object.fromEntries(entries), null, 2);

await writeFile(
  new URL("../src/skill-files.ts", import.meta.url),
  `/** Embedded SKILL.md sources. Regenerate with pnpm --filter @fridgedoor/mcp embed-skills. */
export const skillFiles = ${source};
`,
);
