import { defineRule, type ESTree, type Scope, type Variable } from "@oxlint/plugins";
import { posix } from "node:path";

/** App code, and the cases that Storybook shows as examples. */
const checked = /(?:^|\/)apps\/web\/(?:src\/|test\/.*\.cases\.ts$)/u;

const librarySource = /(?:^|\/)apps\/web\/src\/components\/ui\//u;

const libraryButtons = new Set(["Button", "IconButton", "LinkButton"]);

const libraryDialogs = new Set(["Dialog", "Sheet"]);

const kitDialogs = new Set(["AlertDialog", "Dialog", "Drawer"]);

const mainVariants = new Set(["primary", "danger"]);

const manyCalls = new Set(["map", "flatMap"]);

/** One set of buttons that can show together. */
type Footer = {
  /** Buttons with the `primary` or `danger` look. */
  readonly main: number;
  /** Buttons with any other look. */
  readonly plain: number;
  /** Buttons whose look can't be read from the code. */
  readonly unclear: number;
  /** Whether a main action comes before a plain button, which is the way out. */
  readonly mainFirst: boolean;
};

/** Every set of buttons that some state can show. */
type Footers = ReadonlyArray<Footer>;

/** What the parameters of the functions being read stand for. */
type Bindings = ReadonlyMap<Variable, ESTree.Node>;

type FunctionNode = ESTree.ArrowFunctionExpression | ESTree.Function;

const empty: Footer = { main: 0, plain: 0, unclear: 0, mainFirst: false };

const nothing: Footers = [empty];

const unclear: Footers = [{ ...empty, unclear: 1 }];

const many: Footers = [{ ...empty, unclear: Number.POSITIVE_INFINITY }];

const total = ({ main, plain, unclear }: Footer) => main + plain + unclear;

function distinct(footers: Footers): Footers {
  return [
    ...new Map(
      footers.map((one) => [`${one.main},${one.plain},${one.unclear},${one.mainFirst}`, one]),
    ).values(),
  ];
}

/** Buttons that show at the same time, in the order of the parts. */
function together(parts: ReadonlyArray<Footers>): Footers {
  return parts.reduce(
    (all, part) =>
      distinct(
        all.flatMap((left) =>
          part.map((right) => ({
            main: left.main + right.main,
            plain: left.plain + right.plain,
            unclear: left.unclear + right.unclear,
            mainFirst: left.mainFirst || right.mainFirst || (left.main > 0 && right.plain > 0),
          })),
        ),
      ),
    nothing,
  );
}

/** Buttons that show in different states. */
const either = (parts: ReadonlyArray<Footers>): Footers => distinct(parts.flat());

function keyName(key: ESTree.Node) {
  if (key.type === "Identifier") return key.name;

  return key.type === "Literal" ? String(key.value) : undefined;
}

function unwrap(node: ESTree.Node): ESTree.Node {
  switch (node.type) {
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSNonNullExpression":
    case "ParenthesizedExpression":
    case "ChainExpression":
      return unwrap(node.expression);
    default:
      return node;
  }
}

function isFunction(node: ESTree.Node): node is FunctionNode {
  return (
    node.type === "ArrowFunctionExpression" ||
    node.type === "FunctionExpression" ||
    node.type === "FunctionDeclaration"
  );
}

function property(node: ESTree.ObjectExpression, name: string) {
  for (const entry of node.properties) {
    if (entry.type === "Property" && keyName(entry.key) === name) return entry.value;
  }

  return undefined;
}

/** The first thing a chain such as `h.div.class("row").children(save)` is built on. */
function chainRoot(node: ESTree.Node): ESTree.MemberExpression | undefined {
  const current = unwrap(node);

  if (current.type === "CallExpression") return chainRoot(current.callee);

  if (current.type !== "MemberExpression") return undefined;

  return unwrap(current.object).type === "Identifier" ? current : chainRoot(current.object);
}

export const dialogFooterButtonsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "A dialog or sheet ends with at most two buttons: one way out, such as Cancel, then one main action.",
    },
    messages: {
      tooMany:
        "A dialog's footer holds at most two buttons: one way out, such as Cancel, and one main action. This one can show {{count}}. Move the others into the content.",
      twoPlain:
        "A dialog's footer holds one way out, such as Cancel, and one main action. This one can show two plain buttons. Move the one that isn't a way out into the content, or make it the primary action.",
      twoMain:
        "A dialog's footer holds one way out, such as Cancel, and one main action. This one can show two main actions. Move one into the content.",
      mainFirst:
        "A dialog's footer puts the way out, such as Cancel, first and the main action last, on the right. This one can show the main action first. Swap them.",
    },
  },
  create(context) {
    const filename = context.filename.replaceAll("\\", "/");

    if (!checked.test(filename)) return {};

    const buttons = new Set<string>();
    const dialogs = new Set<string>();
    const kit = new Set<string>();

    function isLibrary(module: string) {
      if (module.startsWith("#components/ui/")) return true;

      return (
        module.startsWith(".") &&
        librarySource.test(posix.join(posix.dirname(filename), module.split(/[?#]/u, 1)[0] ?? ""))
      );
    }

    function variable(node: Extract<ESTree.Node, { type: "Identifier" }>): Variable | undefined {
      let scope: Scope | null = context.sourceCode.getScope(node);

      while (scope !== null) {
        const found = scope.set.get(node.name);

        if (found !== undefined) return found;

        scope = scope.upper;
      }

      return undefined;
    }

    /** What a name stands for, when the file shows it. */
    function definition(node: ESTree.Node, bindings: Bindings): ESTree.Node | undefined {
      if (node.type !== "Identifier") return undefined;

      const found = variable(node);

      if (found === undefined) return undefined;

      const bound = bindings.get(found);

      if (bound !== undefined) return bound;

      const declared = found.defs[0]?.node;

      if (declared === undefined) return undefined;

      if (isFunction(declared)) return declared;

      return declared.type === "VariableDeclarator" && declared.id.type === "Identifier"
        ? (declared.init ?? undefined)
        : undefined;
    }

    function returned(node: FunctionNode) {
      const found: Array<ESTree.Node> = [];

      if (node.body === null) return found;

      if (node.body.type !== "BlockStatement") return [node.body];

      const visit = (current: ESTree.Node) => {
        if (isFunction(current)) return;

        if (current.type === "ReturnStatement") {
          if (current.argument !== null) found.push(current.argument);

          return;
        }

        for (const child of children(current)) visit(child);
      };

      visit(node.body);

      return found;
    }

    function children(node: ESTree.Node): ReadonlyArray<ESTree.Node> {
      const keys = context.sourceCode.visitorKeys[node.type] ?? [];

      return Object.entries(node)
        .filter(([key]) => keys.includes(key))
        .flatMap(([, value]) => value)
        .filter((child) => child !== null && child !== undefined);
    }

    function call(
      node: FunctionNode,
      given: ReadonlyArray<ESTree.Node>,
      bindings: Bindings,
      seen: ReadonlySet<ESTree.Node>,
    ): Footers {
      if (seen.has(node)) return nothing;

      const inner = new Map(bindings);

      node.params.forEach((parameter, index) => {
        const argument = given[index];

        if (parameter.type !== "Identifier" || argument === undefined) return;

        const local = context.sourceCode
          .getDeclaredVariables(node)
          .find(({ name }) => name === parameter.name);

        if (local !== undefined && definition(argument, bindings) !== undefined) {
          inner.set(local, definition(argument, bindings) ?? argument);
        } else if (local !== undefined && argument.type !== "Identifier") {
          inner.set(local, argument);
        }
      });

      const next = new Set(seen).add(node);

      return either(returned(node).map((result) => read(result, inner, next)));
    }

    function look(variant: ESTree.Node | undefined): Footers {
      if (variant === undefined) return [{ ...empty, plain: 1 }];

      const value = unwrap(variant);

      if (value.type === "Literal") {
        return mainVariants.has(String(value.value))
          ? [{ ...empty, main: 1 }]
          : [{ ...empty, plain: 1 }];
      }

      return value.type === "ConditionalExpression"
        ? either([look(value.consequent), look(value.alternate)])
        : unclear;
    }

    /** The buttons an expression can draw. */
    function read(
      expression: ESTree.Node,
      bindings: Bindings,
      seen: ReadonlySet<ESTree.Node>,
    ): Footers {
      const node = unwrap(expression);
      const again = (part: ESTree.Node) => read(part, bindings, seen);

      switch (node.type) {
        case "ArrayExpression":
          return together(node.elements.map((one) => (one === null ? nothing : again(one))));
        case "SpreadElement":
          return again(node.argument);
        case "ConditionalExpression":
          return either([again(node.consequent), again(node.alternate)]);
        case "LogicalExpression":
          return node.operator === "&&"
            ? either([nothing, again(node.right)])
            : either([again(node.left), again(node.right)]);
        case "ArrowFunctionExpression":
        case "FunctionExpression":
          return call(node, [], bindings, seen);
        case "Literal":
        case "TemplateLiteral":
          return nothing;
        case "Identifier": {
          if (node.name === "undefined") return nothing;

          const value = definition(node, bindings);

          if (value === undefined || seen.has(value)) return unclear;

          return isFunction(value)
            ? call(value, [], bindings, seen)
            : read(value, bindings, new Set(seen).add(value));
        }

        case "CallExpression":
          return readCall(node, bindings, seen);
        case "MemberExpression":
          return unclear;
        default:
          return nothing;
      }
    }

    function readCall(
      node: ESTree.CallExpression,
      bindings: Bindings,
      seen: ReadonlySet<ESTree.Node>,
    ): Footers {
      const callee = unwrap(node.callee);

      if (callee.type === "Identifier") {
        if (buttons.has(callee.name)) {
          const options = node.arguments.find((one) => one.type === "ObjectExpression");

          return options === undefined ? unclear : look(property(options, "variant"));
        }

        const local = definition(callee, bindings);

        return local !== undefined && isFunction(local)
          ? call(local, node.arguments, bindings, seen)
          : unclear;
      }

      if (callee.type !== "MemberExpression") return unclear;

      const method = keyName(callee.property);

      if (method !== undefined && manyCalls.has(method)) return many;

      if (method === "match") {
        const cases = node.arguments.find((one) => one.type === "ObjectExpression");

        return cases === undefined
          ? unclear
          : either(
              cases.properties.map((one) =>
                one.type === "Property" ? read(one.value, bindings, seen) : unclear,
              ),
            );
      }

      return element(node, bindings, seen) ?? unclear;
    }

    /** Reads `h.button` and `h.div.children(…)` chains, and parts such as `dialog.close(…)`. */
    function element(
      node: ESTree.CallExpression,
      bindings: Bindings,
      seen: ReadonlySet<ESTree.Node>,
    ): Footers | undefined {
      const root = chainRoot(node);

      if (root === undefined) {
        const callee = unwrap(node.callee);

        return callee.type === "MemberExpression" ? read(callee.object, bindings, seen) : undefined;
      }

      if (unwrap(root.object).type !== "Identifier") return undefined;

      const owner = unwrap(root.object);

      if (owner.type === "Identifier" && owner.name === "h") {
        if (keyName(root.property) === "button") return unclear;

        return together(chainCalls(node, "children").map((one) => read(one, bindings, seen)));
      }

      const wrapped = chainCalls(node, keyName(root.property) ?? "")[0];

      if (wrapped !== undefined) return read(wrapped, bindings, seen);

      return owner.type === "Identifier" ? read(owner, bindings, seen) : undefined;
    }

    /** The arguments a chain passes to one of its methods. */
    function chainCalls(node: ESTree.Node, method: string): ReadonlyArray<ESTree.Node> {
      const current = unwrap(node);

      if (current.type === "MemberExpression") return chainCalls(current.object, method);

      if (current.type !== "CallExpression") return [];

      const callee = unwrap(current.callee);

      return callee.type === "MemberExpression" && keyName(callee.property) === method
        ? [...chainCalls(callee.object, method), ...current.arguments]
        : chainCalls(callee, method);
    }

    function check(node: ESTree.Node, footers: Footers) {
      const most = Math.max(...footers.map(total));

      if (most > 2) {
        context.report({
          node,
          messageId: "tooMany",
          data: { count: Number.isFinite(most) ? String(most) : "any number" },
        });
      } else if (footers.some(({ plain }) => plain > 1)) {
        context.report({ node, messageId: "twoPlain" });
      } else if (footers.some(({ main }) => main > 1)) {
        context.report({ node, messageId: "twoMain" });
      } else if (footers.some(({ mainFirst }) => mainFirst)) {
        context.report({ node, messageId: "mainFirst" });
      }
    }

    /** Whether an element of a hand-built dialog holds buttons and nothing else. */
    function isRow(node: ESTree.Node): boolean {
      const current = unwrap(node);

      if (current.type === "LogicalExpression") return isRow(current.right);

      if (current.type === "MemberExpression") return keyName(current.property) === "button";

      if (current.type !== "CallExpression") return false;

      const callee = unwrap(current.callee);

      if (callee.type === "Identifier") return buttons.has(callee.name);

      if (callee.type === "MemberExpression" && keyName(callee.property) === "map") {
        const draw = current.arguments[0];

        return draw !== undefined && isFunction(draw) && returned(draw).every(isRow);
      }

      const root = chainRoot(current);

      if (root === undefined) return false;

      const owner = unwrap(root.object);

      if (owner.type !== "Identifier") return false;

      if (keyName(root.property) === "button") return true;

      if (owner.name !== "h") {
        const wrapped = chainCalls(current, keyName(root.property) ?? "")[0];

        return wrapped !== undefined && isRow(wrapped);
      }

      const inside = chainCalls(current, "children");

      return inside.length > 0 && inside.every(isRow);
    }

    function checkRows(node: ESTree.Node) {
      if (node.type === "CallExpression" && isRow(node)) {
        check(node, read(node, new Map(), new Set()));

        return;
      }

      for (const child of children(node)) checkRows(child);
    }

    return {
      ImportDeclaration(node) {
        const module = node.source.value;
        const library = isLibrary(module);

        if ((!library && module !== "effect/ui/kit") || node.importKind === "type") return;

        for (const specifier of node.specifiers) {
          if (specifier.type !== "ImportSpecifier" || specifier.importKind === "type") continue;

          const name = keyName(specifier.imported) ?? "";

          if (library && libraryButtons.has(name)) buttons.add(specifier.local.name);

          if (library && libraryDialogs.has(name)) dialogs.add(specifier.local.name);

          if (!library && kitDialogs.has(name)) kit.add(specifier.local.name);
        }
      },
      CallExpression(node) {
        if (node.callee.type !== "Identifier") return;

        const options = node.arguments.find((one) => one.type === "ObjectExpression");

        if (options === undefined) return;

        if (dialogs.has(node.callee.name)) {
          const actions = property(options, "actions");

          if (actions !== undefined) check(actions, read(actions, new Map(), new Set()));
        } else if (kit.has(node.callee.name)) {
          const view = property(options, "view");

          if (view !== undefined) checkRows(view);
        }
      },
    };
  },
});
