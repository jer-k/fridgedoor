import { RuleTester } from "oxlint/plugins-dev";

import { noLibraryRestyleRule } from "./no-library-restyle.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const feature = "apps/web/src/tasks/board.ts";

const named = 'import { Button } from "#components/ui/button";\n';

const relative = 'import { Button } from "../components/ui/button.ts";\n';

tester.run("fridgedoor/no-library-restyle", noLibraryRestyleRule, {
  valid: [
    { filename: feature, code: `${named}h.div.class("row").children(Button(h, { label }));` },
    { filename: feature, code: `${named}Button(h, { label, part: dialog.trigger });` },
    {
      filename: feature,
      code: `${named}Button(h, { label, part: (element) => menu.trigger({ element }) });`,
    },
    {
      filename: feature,
      code: 'import { buttonVariants } from "#components/ui/button"; buttonVariants.map(draw);',
    },
    {
      filename: feature,
      code: 'import { Button } from "effect/ui/kit"; Button(h, { onPress }).class("save");',
    },
    {
      filename: feature,
      code: 'import type { IconGlyph } from "#components/ui/icon"; let glyph: IconGlyph;',
    },
    {
      filename: "apps/web/src/components/ui/dialog.ts",
      code: 'import { Button } from "./button.ts"; Button(h, { label }).class("x");',
    },
    {
      filename: "apps/web/src/components/ui/button.ts",
      code: 'import { buttonClasses } from "./internal/button-look.ts";',
    },
    {
      filename: feature,
      code: 'import { store } from "../tasks/internal/store.ts";',
    },
    {
      filename: "apps/web/src/components/ui/icons/plus.ts",
      code: 'import { IconGlyph } from "../icon.ts"; new IconGlyph([]);',
    },
  ],
  invalid: [
    ...[
      ['import { buttonClasses } from "#components/ui/internal/button-look";', "internal"],
      [
        'import type { ButtonVariant } from "../components/ui/internal/button-look.ts";',
        "internal",
      ],
      ['export { buttonClasses } from "#components/ui/internal/button-look";', "internal"],
      ['export * from "../components/ui/internal/button-look.ts";', "internal"],
      [`${named}Button(h, { label }).class("wide");`, "chain"],
      [`${relative}Button(h, { label }).children("x");`, "chain"],
      [
        'import * as ui from "#components/ui/button"; ui.Button(h, { label }).attr("a", "b");',
        "chain",
      ],
      [`${named}Button(h, { label, class: "wide" });`, "option"],
      [`${named}Button(h, { label, className: "wide" });`, "option"],
      [`${relative}Button(h, { label, style: {} });`, "option"],
      [`${named}Button(h, { label, part: (element) => element.class("x") });`, "part"],
      [
        `${named}Button(h, { label, part: (element) => dialog.trigger(element.style({})) });`,
        "part",
      ],
      [
        `${named}Button(h, { label, part(element) { return element.attrs({ class: "x" }); } });`,
        "part",
      ],
      ['import { IconGlyph } from "#components/ui/icon";', "glyph"],
    ].map(([code, messageId]) => ({
      code: code ?? "",
      filename: feature,
      errors: [{ messageId: messageId ?? "" }],
    })),
    {
      filename: "apps/web/test/tasks/board.cases.ts",
      code: 'import { Button } from "../../src/components/ui/button.ts"; Button(h, { label }).class("x");',
      errors: [{ messageId: "chain" }],
    },
  ],
});
