import { defineRule, type ESTree } from "@oxlint/plugins";

const appSource = /(?:^|\/)apps\/web\/src\//u;

const librarySource = /(?:^|\/)apps\/web\/src\/components\/ui\//u;

/** The CSS variables the installed kit measures or computes, which utilities may read. */
export const kitVariables: ReadonlyArray<string> = [
  "--accordion-panel-height",
  "--accordion-panel-width",
  "--active-tab-bottom",
  "--active-tab-height",
  "--active-tab-left",
  "--active-tab-right",
  "--active-tab-top",
  "--active-tab-width",
  "--anchor-height",
  "--anchor-width",
  "--available-height",
  "--available-width",
  "--collapsible-panel-height",
  "--collapsible-panel-width",
  "--drawer-frontmost-height",
  "--drawer-height",
  "--drawer-keyboard-inset",
  "--drawer-snap-point-offset",
  "--drawer-swipe-movement-x",
  "--drawer-swipe-movement-y",
  "--drawer-swipe-progress",
  "--drawer-swipe-strength",
  "--keyboard-inset",
  "--nested-dialogs",
  "--nested-drawers",
  "--popup-height",
  "--popup-width",
  "--positioner-height",
  "--positioner-width",
  "--scroll-area-corner-height",
  "--scroll-area-corner-width",
  "--scroll-area-overflow-x-end",
  "--scroll-area-overflow-x-start",
  "--scroll-area-overflow-y-end",
  "--scroll-area-overflow-y-start",
  "--scroll-area-thumb-height",
  "--scroll-area-thumb-width",
  "--slider-indicator-size",
  "--slider-indicator-start",
  "--slider-thumb-position",
  "--swipe-movement-x",
  "--swipe-movement-y",
  "--toast-frontmost-height",
  "--toast-height",
  "--toast-index",
  "--toast-offset-y",
  "--toast-swipe-movement-x",
  "--toast-swipe-movement-y",
  "--transform-origin",
  "--ui-kit-arrow-x",
  "--ui-kit-arrow-y",
];

const measured = new Set(kitVariables);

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

const attributeVariant = /^(?:(?:group|peer|in|has|not)-)*(?:data|aria)-\[[^\]]*\](?:\/[\w-]+)?$/u;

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

function allowedValue(value: RegExpExecArray, inLibrary: boolean) {
  const [, name = "", separator, bracketed = "", parenthesised] = value;
  const layout = layoutUtilities.has(name);

  if (separator === "/") return false;

  if (parenthesised === undefined && !/var\(/iu.test(bracketed)) return layout;

  const variable = parenthesised ?? /^var\((--[a-z-]+)\)$/u.exec(bracketed)?.[1];

  return (
    inLibrary && (layout || name === "origin") && variable !== undefined && measured.has(variable)
  );
}

function isRestricted(token: string, inLibrary: boolean) {
  const variants = segments(token);
  const utility = variants.pop() ?? "";

  if (utility === "") return false;

  const value = utilityValue.exec(utility);

  if (value !== null && !allowedValue(value, inLibrary)) return true;

  if (arbitraryProperty.test(utility)) return true;

  return variants.some(
    (variant) =>
      (!inLibrary && (variant === "*" || variant === "**")) ||
      (arbitraryVariant.test(variant) && !(inLibrary && attributeVariant.test(variant))),
  );
}

export const noArbitraryTailwindRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Use Orchard tokens for visual styles. Allow custom grid tracks, placement, offsets and dimensions on the element being laid out.",
    },
    messages: {
      arbitrary:
        "'{{token}}' is outside Orchard's layout utilities. Use theme tokens for appearance and spacing, and style only the wrapper you own.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!appSource.test(filename)) return {};

    const inLibrary = librarySource.test(filename);

    function check(node: ESTree.Node, text: string) {
      for (const token of text.split(/\s+/u)) {
        if (isRestricted(token, inLibrary)) {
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
