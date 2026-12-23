import { RuleTester } from "oxlint/plugins-dev";

import { noKitControlsRule } from "./no-kit-controls.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const feature = "apps/web/src/tasks/board.ts";

const button = 'import { Button } from "effect/ui/kit";';

tester.run("fridgedoor/no-kit-controls", noKitControlsRule, {
  valid: [
    { filename: "apps/web/src/components/ui/button.ts", code: button },
    { filename: "apps/web/test/tasks/board.cases.ts", code: button },
    { filename: "packages/components/src/pager.ts", code: button },
    ...[
      'import { AlertDialog, Dialog, DialogTrigger, Drawer, Menu, Popover, Tooltip } from "effect/ui/kit";',
      'import { Positioning, Swipe, Typeahead, VirtualList } from "effect/ui/kit";',
      'import { fieldValidationProps } from "effect/ui/kit/Field";',
      'import { makeComboboxFilter } from "effect/ui/kit/Combobox";',
      'import * as Dialog from "effect/ui/kit/Dialog";',
      'import type { Button } from "effect/ui/kit";',
      'import type * as Kit from "effect/ui/kit";',
      'import { type ButtonProps, type Switch, Dialog } from "effect/ui/kit";',
      'import * as Kit from "effect/ui/kit"; Kit.Dialog(h); type Draw = typeof Kit.Button;',
      'export type { Button } from "effect/ui/kit";',
      'export { type Switch, Dialog } from "effect/ui/kit";',
      'export type * from "effect/ui/kit";',
      'export * from "effect/ui/kit/Dialog";',
      'const kit = import("effect/ui/kit/Dialog");',
      'type Kit = typeof import("effect/ui/kit");',
      'import { Button } from "#components/ui/button";',
      'import { Button } from "effect/ui/kitten";',
    ].map((code) => ({ code, filename: feature })),
  ],
  invalid: [
    ...[
      button,
      'import { Button as KitButton } from "effect/ui/kit";',
      'import { Button } from "effect/ui/kit/Button";',
      'import * as Kit from "effect/ui/kit"; Kit.Button(h);',
      'import * as Kit from "effect/ui/kit"; Kit["Button"](h);',
      'import * as Kit from "effect/ui/kit"; const { Button: draw } = Kit;',
      'import * as KitButton from "effect/ui/kit/Button"; KitButton.Button(h);',
      'export { Button } from "effect/ui/kit";',
      'export { Button as KitButton } from "effect/ui/kit/Button";',
    ].map((code) => ({ code, filename: feature, errors: [{ messageId: "button" }] })),
    ...[
      "Autocomplete",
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
      "makeCombobox",
      "makeRadioGroup",
      "makeSelect",
      "makeTabs",
      "makeToggleGroup",
    ].map((name) => ({
      code: `import { Dialog, ${name} } from "effect/ui/kit";`,
      filename: "/repo/apps/web/src/components/card.ts",
      errors: [{ messageId: "control" }],
    })),
    ...[
      'export * from "effect/ui/kit";',
      'export * from "effect/ui/kit/Switch";',
      'export * as Kit from "effect/ui/kit";',
      'import * as Kit from "effect/ui/kit"; export { Kit };',
      'const kit = import("effect/ui/kit");',
      "const kit = import(`effect/ui/kit/Select`);",
    ].map((code) => ({ code, filename: feature, errors: [{ messageId: "module" }] })),
  ],
});
