import { RuleTester } from "oxlint/plugins-dev";

import { noRawControlsRule } from "./no-raw-controls.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const feature = "apps/web/src/tasks/board.ts";

tester.run("fridgedoor/no-raw-controls", noRawControlsRule, {
  valid: [
    { filename: feature, code: "h.div.children(h.h2.children(title));" },
    { filename: feature, code: "element.button; event.input; h.el('div');" },
    { filename: feature, code: "const { div, h2 } = h;" },
    { filename: "apps/web/src/components/ui/button.ts", code: "h.button; h.el('input');" },
    { filename: "apps/web/test/tasks/board.cases.ts", code: "h.button;" },
    { filename: "packages/components/src/pager.ts", code: "h.button;" },
  ],
  invalid: [
    ...[
      "h.button.class('save');",
      "h['button'];",
      "h.el('button');",
      "h.el(`button`);",
      "const { button } = h;",
      "({ button: draw } = h);",
      "options.h.button;",
    ].map((code) => ({ code, filename: feature, errors: [{ messageId: "button" }] })),
    ...["h.input;", "h.select;", "h.textarea;", "h.h1.children(title);", "const { h1 } = h;"].map(
      (code) => ({
        code,
        filename: "/repo/apps/web/src/components/card.ts",
        errors: [{ messageId: "control" }],
      }),
    ),
  ],
});
