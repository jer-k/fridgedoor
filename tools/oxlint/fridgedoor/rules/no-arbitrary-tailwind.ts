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

const utilityValue = /^!?-?[a-z@][a-z0-9-]*(?:-|\/)(?:\[(.+)\]|\((.+)\))(?:\/[^\s/]+)?!?$/u;

const arbitraryProperty = /^!?\[-{0,2}[a-z][a-z-]*:.+\](?:\/[^\s/]+)?!?$/u;

const arbitraryVariant = /^\[(?:@|.*&)|^@?[a-z0-9-]+-(?:\[.*\]|\(.*\))(?:\/[\w-]+)?$/u;

const attributeVariant = /^(?:(?:group|peer|in|has|not)-)*(?:data|aria)-\[[^\]]*\](?:\/[\w-]+)?$/u;

/** Splits a class name at the colons between its variants and its utility. */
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

function isArbitrary(token: string, inLibrary: boolean) {
  const variants = segments(token);
  const utility = variants.pop() ?? "";

  if (utility === "") return false;

  const value = utilityValue.exec(utility);

  if (value !== null) {
    const [, bracketed, parenthesised] = value;
    const variable = parenthesised ?? /^var\((--[a-z-]+)\)$/u.exec(bracketed ?? "")?.[1];

    if (!inLibrary || variable === undefined || !measured.has(variable)) return true;
  }

  if (arbitraryProperty.test(utility)) return true;

  return variants.some(
    (variant) => arbitraryVariant.test(variant) && !(inLibrary && attributeVariant.test(variant)),
  );
}

export const noArbitraryTailwindRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "In apps/web/src, use theme utilities. Arbitrary values, properties and variants are rejected; components/ui/ may read the kit's measured variables and use data and aria variants.",
    },
    messages: {
      arbitrary:
        "'{{token}}' is an arbitrary Tailwind value. Use a theme utility, or add a token or @utility in components/ui/.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!appSource.test(filename)) return {};

    const inLibrary = librarySource.test(filename);

    function check(node: ESTree.Node, text: string) {
      for (const token of text.split(/\s+/u)) {
        if (isArbitrary(token, inLibrary)) {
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
