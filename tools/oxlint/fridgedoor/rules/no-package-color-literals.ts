import { defineRule, type ESTree } from "@oxlint/plugins";

const packageSource = /(?:^|\/)packages\/[^/]+\/src\/(.+\.ts)$/u;

const fixture =
  /(?:^|\/)(?:test|tests|fixtures|__fixtures__|__tests__|testing)(?:\/|\.ts$)|\.(?:test|spec|cases|stories|fixtures?)\.ts$/u;

const cssColor =
  /\b(?:rgba?|hsla?|(?:ok)?lab|(?:ok)?lch|hwb|color(?:-mix)?)\(|(?:^|[\s,(:])#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})(?![\w-])/iu;

const cssUrl = /\burl\([^)]*\)/giu;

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

function isFragmentReference(node: ESTree.Node) {
  const parent = node.parent;

  if (parent === null) return false;

  if (parent.type === "VariableDeclarator") {
    return parent.id.type === "Identifier" && referenceNames.test(parent.id.name);
  }

  if (parent.type === "Property") {
    return (
      parent.value === node &&
      parent.key.type === "Identifier" &&
      referenceNames.test(parent.key.name)
    );
  }

  return (
    parent.type === "NewExpression" &&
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
        "Keep CSS hex colours and colour functions out of package TypeScript string and template literals. Test files and fixture modules are exempt.",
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

      if (/^#[\w-]+$/u.test(value) && isFragmentReference(expression)) return;

      if (cssColor.test(value.replace(cssUrl, ""))) {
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
