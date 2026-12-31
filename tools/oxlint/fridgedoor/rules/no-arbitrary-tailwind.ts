import { defineRule, type ESTree } from "@oxlint/plugins";

const appSource = /(?:^|\/)apps\/web\/src\//u;

const librarySource = /(?:^|\/)apps\/web\/src\/components\/ui\//u;

const layoutUtilities = new Set([
  "grid-cols",
  "grid-rows",
  "auto-cols",
  "auto-rows",
  "col",
  "col-start",
  "col-end",
  "col-span",
  "row",
  "row-start",
  "row-end",
  "row-span",
  "top",
  "right",
  "bottom",
  "left",
  "start",
  "end",
  "inset",
  "inset-x",
  "inset-y",
  "inset-s",
  "inset-e",
  "inset-bs",
  "inset-be",
  "translate",
  "translate-x",
  "translate-y",
  "translate-z",
  "size",
  "basis",
  "aspect",
  "w",
  "min-w",
  "max-w",
  "h",
  "min-h",
  "max-h",
  "inline",
  "min-inline",
  "max-inline",
  "block",
  "min-block",
  "max-block",
]);

const utilityValue = /^!?-?([a-z@][a-z0-9-]*)(-|\/)(?:\[(.+)\]|\((.+)\))(?:\/[^\s/]+)?!?$/u;

const arbitraryProperty = /^!?\[-{0,2}[a-z][a-z-]*:.+\](?:\/[^\s/]+)?!?$/u;

const arbitraryVariant = /^\[(?:@|.*&)|^@?[a-z0-9-]+-(?:\[.*\]|\(.*\))(?:\/[\w-]+)?$/u;

function segments(token: string) {
  const parts = [""];
  let depth = 0;

  for (const character of token) {
    if (character === "[" || character === "(") depth += 1;

    if (character === "]" || character === ")") depth -= 1;

    if (character === ":" && depth === 0) parts.push("");
    else parts[parts.length - 1] += character;
  }

  return parts;
}

function allowedValue(value: RegExpExecArray) {
  const [, name = "", separator, bracketed] = value;

  return (
    separator === "-" &&
    layoutUtilities.has(name) &&
    bracketed !== undefined &&
    !/var\(/iu.test(bracketed)
  );
}

function isRestricted(token: string) {
  const variants = segments(token);
  const utility = variants.pop() ?? "";

  if (utility === "") return false;

  const value = utilityValue.exec(utility);

  if (value !== null && !allowedValue(value)) return true;

  if (arbitraryProperty.test(utility)) return true;

  return variants.some(
    (variant) => variant === "*" || variant === "**" || arbitraryVariant.test(variant),
  );
}

export const noArbitraryTailwindRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep custom Tailwind styles in the Orchard component library. Allow app layouts to size and position their own elements.",
    },
    messages: {
      arbitrary:
        "'{{token}}' is outside Orchard's layout utilities. Use theme tokens for appearance and spacing, and style only the wrapper you own.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!appSource.test(filename) || librarySource.test(filename)) return {};

    function check(node: ESTree.Node, text: string) {
      for (const token of text.split(/\s+/u)) {
        if (isRestricted(token)) {
          context.report({ node, messageId: "arbitrary", data: { token } });
        }
      }
    }

    return {
      Literal(node) {
        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ESTree uses one tag for all literal value types.
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? "");
      },
    };
  },
});
