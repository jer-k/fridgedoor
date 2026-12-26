import { defineRule, type ESTree } from "@oxlint/plugins";
import { posix } from "node:path";

const webApp = /(?:^|\/)apps\/web\/(?!src\/components\/ui\/)/u;

const librarySource = /(?:^|\/)apps\/web\/src\/components\/ui\//u;

const styling = new Set(["class", "className", "style"]);

const stylingMethods = new Set(["class", "style", "attr", "attrs"]);

/** Builder methods whose arguments are never the builder that gets drawn. */
const settingMethods = new Set([
  "class",
  "style",
  "attr",
  "attrs",
  "prop",
  "props",
  "on",
  "onMount",
  "key",
  "id",
  "ref",
  "value",
  "children",
]);

function keyName(key: ESTree.Node) {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : undefined;
}

function namesStyling(node: ESTree.Node | undefined) {
  return node?.type === "Literal" && styling.has(String(node.value));
}

function hasStylingKey(node: ESTree.Node | undefined) {
  return (
    node?.type === "ObjectExpression" &&
    node.properties.some(
      (property) => property.type === "Property" && styling.has(keyName(property.key) ?? ""),
    )
  );
}

/** Whether a builder method call puts a class or style on the builder. */
function restyles(method: string, argument: ESTree.Node | undefined) {
  if (method === "class" || method === "style") return true;

  if (method === "attr" || method === "prop") return namesStyling(argument);

  return (method === "attrs" || method === "props") && hasStylingKey(argument);
}

/** What a function body returns, not counting functions inside it. */
function returned(node: ESTree.Node | null | undefined): Array<ESTree.Node> {
  if (node === null || node === undefined) return [];

  switch (node.type) {
    case "ReturnStatement":
      return node.argument === null ? [] : [node.argument];
    case "BlockStatement":
      return node.body.flatMap(returned);
    case "IfStatement":
      return [...returned(node.consequent), ...returned(node.alternate)];
    case "SwitchStatement":
      return node.cases.flatMap((entry) => entry.consequent.flatMap(returned));
    case "TryStatement":
      return [
        ...returned(node.block),
        ...returned(node.handler?.body),
        ...returned(node.finalizer),
      ];
    case "ForStatement":
    case "ForInStatement":
    case "ForOfStatement":
    case "WhileStatement":
    case "DoWhileStatement":
    case "LabeledStatement":
      return returned(node.body);
    default:
      return [];
  }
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
      element:
        "Don't put a class or style on the element a library component draws on. Use the component's options, or add one in components/ui/.",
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

    /** Every value a name in this file is given. */
    function valuesOf(node: ESTree.Node & { readonly type: "Identifier" }) {
      let scope: ReturnType<typeof context.sourceCode.getScope> | null =
        context.sourceCode.getScope(node);

      while (scope !== null) {
        const variable = scope.set.get(node.name);

        if (variable !== undefined) {
          const declared = variable.defs.flatMap((definition) =>
            definition.type === "FunctionName" ? [definition.node] : [],
          );

          const written = variable.references.flatMap((reference) =>
            reference.writeExpr === null || reference.writeExpr === undefined
              ? []
              : [reference.writeExpr],
          );

          return [...declared, ...written];
        }

        scope = scope.upper;
      }

      return [];
    }

    /**
     * Follows an expression that ends up as the `element` of a library call,
     * through names, helpers in this file and kit parts, and reports each class
     * or style put on it.
     */
    function checkElement(node: ESTree.Node, seen: Set<ESTree.Node>) {
      if (seen.has(node)) return;

      seen.add(node);

      const follow = (next: ESTree.Node | null | undefined) => {
        if (next !== null && next !== undefined) checkElement(next, seen);
      };

      switch (node.type) {
        case "Identifier":
          valuesOf(node).forEach(follow);
          break;
        case "ConditionalExpression":
          follow(node.consequent);
          follow(node.alternate);
          break;
        case "LogicalExpression":
          follow(node.left);
          follow(node.right);
          break;
        case "ChainExpression":
        case "TSAsExpression":
        case "TSSatisfiesExpression":
        case "TSNonNullExpression":
          follow(node.expression);
          break;
        case "MemberExpression":
          follow(node.object);
          break;
        case "ArrowFunctionExpression":
        case "FunctionExpression":
        case "FunctionDeclaration":
          if (node.body?.type === "BlockStatement") returned(node.body).forEach(follow);
          else follow(node.body);
          break;
        case "ObjectExpression":
          for (const property of node.properties) {
            if (property.type === "Property" && keyName(property.key) === "element") {
              follow(property.value);
            }
          }

          break;
        case "CallExpression": {
          const { callee } = node;
          const method = callee.type === "MemberExpression" ? keyName(callee.property) : undefined;

          if (method !== undefined && restyles(method, node.arguments[0])) {
            context.report({ node, messageId: "element" });
          }

          follow(callee);

          if (method === undefined || !settingMethods.has(method)) node.arguments.forEach(follow);
          break;
        }
      }
    }

    /** Checks the `element` option of a library call, however its options are written. */
    function checkElementOption(options: ESTree.Node, seen: Set<ESTree.Node>) {
      if (options.type === "Identifier") {
        for (const value of valuesOf(options)) {
          if (value.type === "ObjectExpression") checkElement(value, seen);
        }
      } else if (options.type === "ObjectExpression") {
        checkElement(options, seen);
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

          const seen = new Set<ESTree.Node>();

          for (const argument of node.arguments) {
            checkElementOption(argument, seen);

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
