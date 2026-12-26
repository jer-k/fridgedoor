import { RuleTester } from "oxlint/plugins-dev";

import { noLibraryRestyleRule } from "./no-library-restyle.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const feature = "apps/web/src/tasks/board.ts";

const stack = 'import { Stack } from "#components/ui/stack";\n';

const named = 'import { Button } from "#components/ui/button";\n';

const relative = 'import { Button } from "../components/ui/button.ts";\n';

tester.run("fridgedoor/no-library-restyle", noLibraryRestyleRule, {
  valid: [
    ...[
      'Stack(h, { element: h.ul, children: [h.li.class("row")] });',
      'Stack(h, { element: h.ul.children(h.li.class("row")), children });',
      'Stack(h, { element: h.form.key("x").on("submit", Saved()), children });',
      'Stack(h, { element: h.section.attr("aria-labelledby", id).attrs({ "data-busy": "" }), children });',
      'const list = h.ul.key("x"); Stack(h, { element: list, children });',
      'const row = (h) => h.li.key("x"); Stack(h, { element: row(h), children });',
      'Stack(h, { element: form.root(h.form.key("x")), children });',
      'const wide = h.div.class("wide"); h.div.children(wide, Stack(h, { children }));',
      'function element() { return h.div.class("x"); } Stack(h, { children: [element()] });',
      'const element = h.div; { const other = element.class("x"); draw(other); } Stack(h, { element, children });',
    ].map((code) => ({ filename: feature, code: `${stack}${code}` })),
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
      'Stack(h, { element: h.ul.class("wide"), children });',
      'Stack(h, { element: h.ul.key("x").style({ gap: "1px" }).on("click", Saved()), children });',
      'Stack(h, { element: h.ul.attr("class", "wide"), children });',
      'Stack(h, { element: h.ul.attrs({ style: "gap: 1px" }), children });',
      'Stack(h, { element: h.ul.prop("className", "wide"), children });',
      'const list = h.ul.class("wide"); Stack(h, { element: list, children });',
      'const element = h.ul.class("wide"); Stack(h, { element, children });',
      'const list = h.ul.class("wide"); const keyed = list.key("x"); Stack(h, { element: keyed, children });',
      'let list = h.ul; list = list.class("wide"); Stack(h, { element: list, children });',
      'const row = (h) => h.li.class("wide"); Stack(h, { element: row(h), children });',
      'function row(h) { if (busy) { return h.li.class("wide"); } return h.li; } Stack(h, { element: row(h).key("x"), children });',
      'const row = (h) => { const item = h.li.class("wide"); return item; }; Stack(h, { element: row(h), children });',
      'Stack(h, { element: busy ? h.ul.class("wide") : h.ul, children });',
      'Stack(h, { element: busy && h.ul.class("wide"), children });',
      'Stack(h, { element: form.root(h.form.class("wide")), children });',
      'Stack(h, { element: menu.group({ element: h.div.class("wide"), group }), children });',
      'Stack(h, { element: h.div.forward((node) => node.class("wide")), children });',
      'const options = { element: h.ul.class("wide"), children }; Stack(h, options);',
    ].map((code) => ({
      code: `${stack}${code}`,
      filename: feature,
      errors: [{ messageId: "element" }],
    })),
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
