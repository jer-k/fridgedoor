import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";
import { leadingJsdoc } from "../jsdoc.ts";

export const requireExportJsdocRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Require JSDoc on all local exported declarations in package sources." },
    messages: {
      missingJsdoc: "Document this exported declaration with a JSDoc block.",
    },
  },
  create(context) {
    const source = context.sourceCode;
    const checked = new Set<ESTree.Node>();

    const check = (node: ESTree.Node) => {
      const parent = node.parent;

      const declaration =
        parent?.type === "ExportNamedDeclaration" || parent?.type === "ExportDefaultDeclaration"
          ? parent
          : node;

      if (checked.has(declaration)) return;

      checked.add(declaration);

      if (leadingJsdoc(source, declaration) || leadingJsdoc(source, node)) return;
      context.report({ node: declaration, messageId: "missingJsdoc" });
    };

    const checkBinding = (name: string, node: ESTree.Node) => {
      const variable = source.getScope(node).set.get(name);

      for (const definition of variable?.defs ?? []) {
        if (definition.type === "ImportBinding") continue;
        check(
          definition.type === "Variable" ? (definition.parent ?? definition.node) : definition.node,
        );
      }
    };

    return {
      ExportNamedDeclaration(node) {
        if (node.declaration !== null) check(node.declaration);

        if (node.source !== null) return;

        for (const { local } of node.specifiers) {
          if (local.type === "Identifier") checkBinding(local.name, node);
        }
      },
      ExportDefaultDeclaration(node) {
        if (node.declaration.type === "Identifier") checkBinding(node.declaration.name, node);
        else check(node.declaration);
      },
    };
  },
});
