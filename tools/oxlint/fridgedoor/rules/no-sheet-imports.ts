import { defineRule, type ESTree } from "@oxlint/plugins";
import { posix } from "node:path";

const appSource = /(?:^|\/)apps\/web\/src\//u;

const sheet = /(?:^|\/)apps\/web\/src\/components\/ui\/sheet(?:\.[jt]s)?$/u;

export const noSheetImportsRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Keep deprecated Sheet out of new app code." },
    messages: {
      deprecated:
        "Sheet is deprecated. Use an inline control for immediate changes, Dialog for simple edits or a dedicated Page for a multi-field form.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!appSource.test(filename)) return {};

    function check(node: ESTree.Node, source: string) {
      const path = source
        .replace(/^#components\//u, "apps/web/src/components/")
        .replace(/[?#].*$/u, "");

      if (
        sheet.test(
          path.startsWith(".") ? posix.join(posix.dirname(filename), path) : posix.normalize(path),
        )
      ) {
        context.report({ node, messageId: "deprecated" });
      }
    }

    return {
      ImportDeclaration(node) {
        check(node.source, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source !== null) check(node.source, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value);
      },
      TSImportType(node) {
        check(node.source, node.source.value);
      },
      ImportExpression({ source }) {
        if (source.type === "Literal") check(source, String(source.value));

        if (source.type === "TemplateLiteral" && source.expressions.length === 0) {
          check(source, source.quasis[0]?.value.cooked ?? "");
        }
      },
    };
  },
});
