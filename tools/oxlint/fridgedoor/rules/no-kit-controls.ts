import { defineRule, type ESTree } from "@oxlint/plugins";

const appSource = /(?:^|\/)apps\/web\/src\/(?!components\/ui\/)/u;

const kitModule = /^effect\/ui\/kit(?:\/([^/]+?))?(?:\.[jt]s)?$/u;

const controlModules = new Set([
  "Autocomplete",
  "Button",
  "Calendar",
  "Checkbox",
  "CheckboxGroup",
  "Combobox",
  "DateField",
  "DatePicker",
  "Field",
  "FileDrop",
  "Input",
  "NumberField",
  "OTPField",
  "Progress",
  "RadioGroup",
  "RangeCalendar",
  "Select",
  "Slider",
  "Switch",
  "Tabs",
  "TimeField",
  "Toggle",
  "ToggleGroup",
]);

const controls = new Set([
  ...controlModules,
  "makeCombobox",
  "makeRadioGroup",
  "makeSelect",
  "makeTabs",
  "makeToggleGroup",
]);

function nameOf(node: ESTree.Node) {
  if (node.type === "Identifier") return node.name;

  return node.type === "Literal" ? String(node.value) : undefined;
}

/** Whether taking the whole module, rather than named exports, takes a control with it. */
function holdsControls(module: string) {
  const match = kitModule.exec(module);

  if (match === null) return false;

  const subpath = match[1];

  return subpath === undefined || subpath === "index" || controlModules.has(subpath);
}

export const noKitControlsRule = defineRule({
  meta: {
    type: "problem",
    docs: {
      description:
        "In apps/web/src outside components/ui/, use the component library's controls rather than importing the Effect UI kit's.",
    },
    messages: {
      button:
        "Use Button from #components/ui/button instead of the kit's Button. For a kit trigger or close button, pass its part: Button(h, { label, part: dialog.trigger }).",
      control:
        "Use the library's component for the kit's {{name}} from #components/ui/. If none exists yet, add one there; see docs/component-library.md.",
      module:
        "Don't take all of {{module}}, which includes kit controls. Import the overlay or behavior you need by name, and use the library's controls from #components/ui/.",
    },
  },
  create(context) {
    if (!appSource.test(context.filename.replaceAll("\\", "/"))) return {};

    function report(node: ESTree.Node, name: string | undefined) {
      if (name === undefined || !controls.has(name)) return;

      context.report({ node, messageId: name === "Button" ? "button" : "control", data: { name } });
    }

    function reportModule(node: ESTree.Node, module: string) {
      if (holdsControls(module)) {
        context.report({ node, messageId: "module", data: { module } });
      }
    }

    function destructured(pattern: ESTree.Node) {
      if (pattern.type !== "ObjectPattern") return;

      for (const property of pattern.properties) {
        if (property.type === "Property") report(property, nameOf(property.key));
      }
    }

    /** Follows each use of a namespace import to the controls taken from it. */
    function namespaceUses(specifier: ESTree.ImportNamespaceSpecifier, module: string) {
      for (const variable of context.sourceCode.getDeclaredVariables(specifier)) {
        for (const { identifier } of variable.references) {
          const { parent } = identifier;

          if (parent?.type === "MemberExpression" && parent.object === identifier) {
            if (!parent.computed || parent.property.type === "Literal") {
              report(parent, nameOf(parent.property));
            }
          } else if (parent?.type === "VariableDeclarator" && parent.init === identifier) {
            destructured(parent.id);
          } else if (parent?.type === "ExportSpecifier") {
            if (parent.exportKind !== "type") reportModule(parent, module);
          }
        }
      }
    }

    return {
      ImportDeclaration(node) {
        const module = node.source.value;

        if (node.importKind === "type" || !kitModule.test(module)) return;

        for (const specifier of node.specifiers) {
          if (specifier.type === "ImportNamespaceSpecifier") namespaceUses(specifier, module);
          else if (specifier.type === "ImportSpecifier" && specifier.importKind !== "type") {
            report(specifier, nameOf(specifier.imported));
          }
        }
      },
      ExportNamedDeclaration(node) {
        if (node.source === null || node.exportKind === "type") return;

        if (!kitModule.test(node.source.value)) return;

        for (const specifier of node.specifiers) {
          if (specifier.exportKind !== "type") report(specifier, nameOf(specifier.local));
        }
      },
      ExportAllDeclaration(node) {
        if (node.exportKind !== "type") reportModule(node, node.source.value);
      },
      ImportExpression(node) {
        const { source } = node;

        if (source.type === "Literal") reportModule(node, String(source.value));

        if (source.type === "TemplateLiteral" && source.expressions.length === 0) {
          reportModule(node, source.quasis[0]?.value.cooked ?? "");
        }
      },
    };
  },
});
