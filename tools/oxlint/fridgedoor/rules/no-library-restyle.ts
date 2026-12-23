import { defineRule, type ESTree } from "@oxlint/plugins";
import { posix } from "node:path";

const webApp = /(?:^|\/)apps\/web\/(?!src\/components\/ui\/)/u;

const librarySource = /(?:^|\/)apps\/web\/src\/components\/ui\//u;

const styling = new Set(["class", "className", "style"]);

const stylingMethods = new Set(["class", "style", "attr", "attrs"]);

function keyName(key: ESTree.Node) {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : undefined;
}

export const noLibraryRestyleRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "Outside components/ui/, use library components as they are: no chaining, classes or styles, no internals, and no new icon glyphs.",
    },
    messages: {
      chain:
        "Don't chain onto a library component. Use its options, such as variant, or add an option in components/ui/.",
      option:
        "Don't pass {{name}} to a library component. Use its options, or add one in components/ui/. Lay it out with a wrapper element.",
      part: "A part callback applies a kit part only, such as dialog.trigger. Don't call .{{name}} in it.",
      glyph:
        "Icon glyphs belong to the library. Import one from #components/ui/icons/, or add a file there.",
      internal:
        "components/ui/internal/ belongs to the library. Use the component that draws it, from #components/ui/.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!webApp.test(filename)) return {};

    const functions = new Set<string>();
    const namespaces = new Set<string>();

    function isLibrary(module: string) {
      if (module.startsWith("#components/ui/")) return true;

      return (
        module.startsWith(".") &&
        librarySource.test(posix.join(posix.dirname(filename), module.split(/[?#]/u, 1)[0] ?? ""))
      );
    }

    function isLibraryCall(node: ESTree.Node) {
      if (node.type !== "CallExpression") return false;

      const { callee } = node;

      if (callee.type === "Identifier") return functions.has(callee.name);

      return (
        callee.type === "MemberExpression" &&
        callee.object.type === "Identifier" &&
        namespaces.has(callee.object.name)
      );
    }

    /** Whether the node sits inside the `part` option of a library call. */
    function inPart(node: ESTree.Node) {
      let current: ESTree.Node | null = node;

      while (current !== null) {
        const parent: ESTree.Node | null = current.parent ?? null;

        if (
          parent?.type === "Property" &&
          parent.value === current &&
          keyName(parent.key) === "part"
        ) {
          const call = parent.parent?.parent;

          if (call !== undefined && call !== null && isLibraryCall(call)) return true;
        }

        current = parent;
      }

      return false;
    }

    function reportInternal(node: ESTree.Node, module: string) {
      if (isLibrary(module) && /\/internal\//u.test(module)) {
        context.report({ node, messageId: "internal" });
      }
    }

    return {
      ExportNamedDeclaration(node) {
        if (node.source !== null) reportInternal(node, node.source.value);
      },
      ExportAllDeclaration(node) {
        reportInternal(node, node.source.value);
      },
      ImportDeclaration(node) {
        reportInternal(node, node.source.value);

        if (!isLibrary(node.source.value) || node.importKind === "type") return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") {
            namespaces.add(specifier.local.name);
          } else if (specifier.type === "ImportDefaultSpecifier") {
            functions.add(specifier.local.name);
          } else if (specifier.importKind !== "type") {
            functions.add(specifier.local.name);

            if (keyName(specifier.imported) === "IconGlyph") {
              context.report({ node: specifier, messageId: "glyph" });
            }
          }
        }
      },
      CallExpression(node) {
        const { callee, parent } = node;

        if (isLibraryCall(node)) {
          if (parent?.type === "MemberExpression" && parent.object === node) {
            context.report({ node: parent, messageId: "chain" });
          }

          for (const argument of node.arguments) {
            if (argument.type !== "ObjectExpression") continue;

            for (const property of argument.properties) {
              if (property.type !== "Property") continue;

              const name = keyName(property.key);

              if (name !== undefined && styling.has(name)) {
                context.report({ node: property, messageId: "option", data: { name } });
              }
            }
          }
        }

        if (callee.type !== "MemberExpression") return;

        const method = keyName(callee.property);

        if (method !== undefined && stylingMethods.has(method) && inPart(node)) {
          context.report({ node, messageId: "part", data: { name: method } });
        }
      },
    };
  },
});
