import { defineRule, type ESTree } from "@oxlint/plugins";
import { posix } from "node:path";

const appSource = /(?:^|\/)apps\/web\/src\/(?!components\/)/u;

const packageUi = /^@fridgedoor\/(?:calendar\/ui|components\/(?:pager|carousel|lightbox))(?:\/|$)/u;

const packageUiSource =
  /(?:^|\/)packages\/(?:calendar\/src\/ui(?:\/|$)|components\/src\/(?:pager|carousel|lightbox)(?:\.ts$|\.css$|\/|$))/u;

const dndSource = /(?:^|\/)packages\/components\/src\/dnd(?:\/(?:index|drag-area)(?:\.ts)?|\/)?$/u;

const relativeModule = /^\.\.?(?:\/|$)/u;

const dnd = "@fridgedoor/components/dnd";

function nameOf(binding: ESTree.IdentifierName | ESTree.StringLiteral) {
  return binding.type === "Identifier" ? binding.name : binding.value;
}

export const noPackageUiImportsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "In apps/web/src, reserve calendar UI and Pager, Carousel and Lightbox imports and re-exports (including CSS and types) for components/. For dnd, block DragArea and whole-module access. Named helpers and types remain available.",
    },
    messages: {
      packageUi: "Use an app component from apps/web/src/components/ to access package UI.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!appSource.test(filename)) return {};

    function check(source: ESTree.Node, module: string, usesDragArea: boolean) {
      const path = relativeModule.test(module)
        ? posix.join(posix.dirname(filename), module.split(/[?#]/u, 1)[0] ?? "")
        : "";

      if (
        packageUi.test(module) ||
        packageUiSource.test(path) ||
        (usesDragArea && (module === dnd || dndSource.test(path)))
      ) {
        context.report({ node: source, messageId: "packageUi" });
      }
    }

    return {
      ImportDeclaration(node) {
        check(
          node.source,
          node.source.value,
          node.specifiers.some(
            (specifier) =>
              specifier.type === "ImportNamespaceSpecifier" ||
              (specifier.type === "ImportSpecifier" && nameOf(specifier.imported) === "DragArea"),
          ),
        );
      },
      ExportNamedDeclaration(node) {
        if (node.source === null) return;

        check(
          node.source,
          node.source.value,
          node.specifiers.some(({ local }) => nameOf(local) === "DragArea"),
        );
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value, true);
      },
      TSImportType(node) {
        const qualifier = node.qualifier;

        check(
          node.source,
          node.source.value,
          qualifier?.type !== "Identifier" || qualifier.name === "DragArea",
        );
      },
      ImportExpression(node) {
        const source = node.source;

        // oxlint-disable-next-line anti-slop/no-runtime-typeof -- ESTree uses one tag for all literal value types.
        if (source.type === "Literal" && typeof source.value === "string")
          check(source, source.value, true);

        if (source.type === "TemplateLiteral" && source.expressions.length === 0) {
          check(source, source.quasis[0]?.value.cooked ?? "", true);
        }
      },
    };
  },
});
