import { defineRule, type ESTree } from "@oxlint/plugins";
import colorNames from "color-name";

const packageSource = /(?:^|\/)packages\/[^/]+\/src\/(.+\.ts)$/u;

const fixture =
  /(?:^|\/)(?:test|tests|fixtures|__fixtures__|__tests__|testing)(?:\/|\.ts$)|\.(?:test|spec|cases|stories|fixtures?)\.ts$/u;

const cssColor =
  /\b(?:rgba?|hsla?|(?:ok)?lab|(?:ok)?lch|hwb|light-dark|color(?:-mix)?)\(|(?:^|[\s,(:])#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\w-])/iu;

const cssUrl = /\burl\([^)]*\)/giu;

const colorProperty = /(?:colou?r|background|border|outline|shadow|fill|stroke)$/iu;

const namedColors = new Set([...Object.keys(colorNames), "transparent"]);

function containsColorName(text: string) {
  return text
    .toLowerCase()
    .split(/[\s,()]+/u)
    .some((word) => namedColors.has(word));
}

function hasNamedColor(value: string, binding: string) {
  if (colorProperty.test(binding) && containsColorName(value)) return true;

  for (const [, property, text] of value.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:\s*([^;}]+)/gu)) {
    if (property && text && colorProperty.test(property) && containsColorName(text)) return true;
  }

  return false;
}

const referenceNames = /^(?:id|href|selector)$/u;

const selectorMethods =
  /^(?:querySelector(?:All)?|closest|matches|webkitMatchesSelector|msMatchesSelector|getElementById)$/u;

function isSelectorArgument(node: ESTree.Node) {
  const parent = node.parent;

  return (
    parent?.type === "CallExpression" &&
    parent.arguments[0] === node &&
    parent.callee.type === "MemberExpression" &&
    !parent.callee.computed &&
    parent.callee.property.type === "Identifier" &&
    selectorMethods.test(parent.callee.property.name)
  );
}

function bindingName(node: ESTree.Node) {
  const parent = node.parent;

  if (parent?.type === "VariableDeclarator" && parent.id.type === "Identifier") {
    return parent.id.name;
  }

  if (parent?.type === "Property" && parent.value === node) {
    if (parent.key.type === "Identifier") return parent.key.name;

    if (parent.key.type === "Literal") return String(parent.key.value);
  }

  return "";
}

function isUrlArgument(node: ESTree.Node) {
  const parent = node.parent;

  return (
    parent?.type === "NewExpression" &&
    parent.arguments[0] === node &&
    parent.callee.type === "Identifier" &&
    parent.callee.name === "URL"
  );
}

export const noPackageColorLiteralsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Keep hex colours, CSS colour functions and named colours in style values out of package TypeScript. Test files and fixture modules are exempt.",
    },
    messages: {
      color: "Move this colour or colour expression to CSS.",
    },
  },
  create(context) {
    const path = packageSource.exec(context.filename.replaceAll("\\", "/"))?.[1];

    if (path === undefined || fixture.test(path)) return {};

    function check(node: ESTree.Node, value: string, expression = node) {
      if (isSelectorArgument(expression)) return;

      const binding = bindingName(expression);

      if (/^#[\w-]+$/u.test(value) && (referenceNames.test(binding) || isUrlArgument(expression)))
        return;

      const css = value.replace(cssUrl, "");

      if (cssColor.test(css) || hasNamedColor(css, binding)) {
        context.report({ node, messageId: "color" });
      }
    }

    return {
      Literal(node) {
        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ESTree uses one tag for all literal value types.
        if (typeof node.value === "string") check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw, node.parent);
      },
    };
  },
});
