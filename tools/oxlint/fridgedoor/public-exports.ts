import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseSync } from "oxc-parser";

const packages = new Map<string, Map<string, Set<string>>>();

function collectExports(root: string) {
  const manifest = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8"));
  const files = new Map<string, Set<string>>();
  const modules = new Map<string, ReturnType<typeof parseSync>["module"]>();

  const visit = (path: string, name: string) => {
    const names = files.get(path) ?? new Set<string>();

    if (names.has(name) || names.has("*")) return;
    names.add(name);
    files.set(path, names);

    const info = modules.get(path) ?? parseSync(path, readFileSync(path, "utf8")).module;
    modules.set(path, info);

    for (const statement of info.staticExports) {
      for (const entry of statement.entries) {
        const request = entry.moduleRequest?.value;

        if (!request?.startsWith(".") || !request.endsWith(".ts")) continue;
        const target = resolve(dirname(path), request);

        if (entry.importName.kind === "AllButDefault") {
          if (name !== "default") visit(target, name === "*" ? "all-named" : name);
        } else {
          const exported = entry.exportName.name ?? "default";

          if (isPublicName(names, exported)) visit(target, entry.importName.name ?? "*");
        }
      }
    }
  };

  for (const entry of Object.values<string>(manifest.exports)) {
    if (entry.startsWith("./src/") && entry.endsWith(".ts")) {
      visit(resolve(root, entry), "*");
    }
  }

  return files;
}

export function isPublicName(names: Set<string>, name: string) {
  return names.has("*") || names.has(name) || (name !== "default" && names.has("all-named"));
}

export function publicExports(filename: string) {
  const path = resolve(filename);

  const root =
    /^(.*[/\\]packages[/\\](?:calendar|components|storybook-effect-ui))[/\\]src[/\\]/u.exec(
      path,
    )?.[1];

  if (!root) return undefined;
  const files = packages.get(root) ?? collectExports(root);
  packages.set(root, files);

  return files.get(path);
}
