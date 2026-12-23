import { defineRule, type ESTree } from "@oxlint/plugins";

const appSource = /(?:^|\/)apps\/web\/src\/(?!components\/ui\/)/u;

const controls = new Set(["button", "input", "select", "textarea", "h1"]);

function propertyName(node: ESTree.MemberExpression) {
  if (node.property.type === "Identifier" && !node.computed) return node.property.name;

  return node.property.type === "Literal" ? String(node.property.value) : undefined;
}

function isHelper(node: ESTree.Node | null) {
  if (node === null) return false;

  if (node.type === "Identifier") return node.name === "h";

  return node.type === "MemberExpression" && propertyName(node) === "h";
}

export const noRawControlsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "In apps/web/src outside components/ui/, draw buttons, form controls and page headings with the component library.",
    },
    messages: {
      button:
        "Use Button from #components/ui/button instead of a raw button. For a kit trigger or close button, pass its part: Button(h, { label, part: dialog.trigger }).",
      control:
        "Use the library's component for {{tag}} from #components/ui/. If none exists yet, add one there; see docs/component-library.md.",
    },
  },
  create(context) {
    if (!appSource.test(context.filename.replaceAll("\\", "/"))) return {};

    function report(node: ESTree.Node, tag: string) {
      if (!controls.has(tag)) return;

      context.report({ node, messageId: tag === "button" ? "button" : "control", data: { tag } });
    }

    function destructured(pattern: ESTree.Node, value: ESTree.Node | null) {
      if (pattern.type !== "ObjectPattern" || !isHelper(value)) return;

      for (const property of pattern.properties) {
        if (property.type !== "Property") continue;

        const { key } = property;

        if (key.type === "Identifier") report(property, key.name);
        else if (key.type === "Literal") report(property, String(key.value));
      }
    }

    return {
      MemberExpression(node) {
        const name = propertyName(node);

        if (name !== undefined && isHelper(node.object)) report(node, name);
      },
      CallExpression(node) {
        const { callee } = node;

        if (callee.type !== "MemberExpression" || !isHelper(callee.object)) return;

        if (propertyName(callee) !== "el") return;

        const tag = node.arguments[0];

        if (tag?.type === "Literal") report(node, String(tag.value));

        if (tag?.type === "TemplateLiteral" && tag.expressions.length === 0) {
          report(node, tag.quasis[0]?.value.cooked ?? "");
        }
      },
      VariableDeclarator(node) {
        destructured(node.id, node.init);
      },
      AssignmentExpression(node) {
        destructured(node.left, node.right);
      },
    };
  },
});
