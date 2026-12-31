import { RuleTester } from "oxlint/plugins-dev";

import { dialogFooterButtonsRule } from "./dialog-footer-buttons.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const filename = "apps/web/src/tasks/editor.ts";

const library = `
import { Button } from "#components/ui/button";
import { Dialog } from "#components/ui/dialog";
import { Sheet } from "../components/ui/sheet.ts";
`;

const kit = 'import { Dialog, Drawer as KitDrawer } from "effect/ui/kit";\n';

const cancel = 'Button(h, { label: "Cancel", part: close })';

const save = 'Button(h, { label: "Save", variant: "primary" })';

const remove = 'Button(h, { label: "Delete", variant: "danger" })';

const plain = 'Button(h, { label: "Refresh" })';

const footer = (actions: string) => `${library}Dialog(h, { title, actions: ${actions} });`;

const view = (content: string) =>
  `${kit}Dialog(h, { view: (dialog) => dialog.popup(h.div).children(h.h2.children(title), ${content}) });`;

tester.run("fridgedoor/dialog-footer-buttons", dialogFooterButtonsRule, {
  valid: [
    footer(`(close) => [${cancel}, ${save}]`),
    footer(`(close) => [${remove}, ${cancel}]`),
    footer(`(close) => [${cancel}]`),
    footer("() => []"),
    footer(`(close) => [${save}]`),
    footer(`(close) => [ready && ${save}]`),
    footer(`(close) => [${save}, imported(h)]`),
    footer(`(close) => [imported(h), ${save}]`),
    footer(
      `(close) => { const next = ready && ${save}; const out = ${cancel}; return next ? [out, next] : [out]; }`,
    ),
    footer(
      `(close) => Phase.match(phase, { A: () => [${cancel}, ${save}], B: () => [${remove}, ${cancel}], C: () => [${save}] })`,
    ),
    `${library}const wrap = (key, button) => h.div.key(key).children(button); Dialog(h, { actions: (close) => [wrap("back", ${cancel}), wrap("save", ${save})] });`,
    view("h.div.children(dialog.close(h.button).children(label), h.button.children(save))"),
    view("h.div.children(h.button.children(save), dialog.close(h.button).children(label))"),
    footer(`(close) => done ? [${cancel}] : [${cancel}, ${save}]`),
    footer(`(close) => busy ? [${cancel}, ${save}] : [${remove}, ${cancel}]`),
    footer(`(close) => Phase.match(phase, { A: () => [${cancel}, ${save}], B: () => [${plain}] })`),
    footer(
      `(close) => { if (busy) return [${save}]; const next = ready && ${save}; return [${cancel}, next]; }`,
    ),
    footer(`(close) => [${cancel}, imported(h)]`),
    `${library}Dialog(h, { children: [${plain}, ${plain}, ${plain}], actions: (close) => [${cancel}, ${save}] });`,
    `import { Dialog } from "../feature/dialog.ts"; ${library.split("\n")[1]} Dialog(h, { actions: () => [${plain}, ${plain}] });`,
    view(
      "h.p.children(note), h.div.children(dialog.close(h.button).children(label), h.button.children(save))",
    ),
    view("h.button.children(a), h.p.children(note), h.button.children(b), h.button.children(c)"),
  ].map((code) => ({ code, filename })),
  invalid: [
    ...[
      footer(`(close) => [${save}, ${cancel}]`),
      footer(`(close) => [${cancel}, ${remove}]`),
      footer(`(close) => [${cancel}, busy ? ${save} : ${remove}]`),
      footer(`(close) => [ready && ${save}, ${cancel}]`),
      footer(`(close) => done ? [${cancel}] : [${save}, ${cancel}]`),
      footer(`(close) => [busy ? ${save} : ${remove}, ${cancel}]`),
      footer(`(close) => [${save}, busy ? ${cancel} : ${plain}]`),
      footer(
        'Phase.match(phase, { A: () => [Button(h, { label: "Cancel" })], B: () => [Button(h, { label: "Add", variant: bad ? "danger" : "primary" }), Button(h, { label: "Cancel" })] })',
      ),
      footer(
        `(close) => { const next = ready && ${save}; const out = ${cancel}; return next ? [next, out] : [out]; }`,
      ),
      `${library}const actions = (close) => { const dismiss = () => ${cancel}; return [${save}, dismiss()]; }; Sheet(h, { actions });`,
      `${library}const wrap = (key, button) => h.div.key(key).children(button).attr("a", ""); Dialog(h, { actions: (close) => [wrap("save", ${save}), wrap("back", ${cancel})] });`,
      `${library}function rows(close) { return [${save}, ${cancel}]; } Dialog(h, { actions: (close) => rows(close) });`,
      `${kit}import { Button } from "#components/ui/button"; Dialog(h, { view: (dialog) => dialog.popup(h.div).children(h.div.children(${save}, ${plain})) });`,
    ].map((code) => ({ code, filename, errors: [{ messageId: "wrongOrder" }] })),
    ...[
      [footer(`(close) => [${cancel}, ${plain}, ${save}]`), "tooMany"],
      [footer(`(close) => [${cancel}, step > 0 && ${plain}, ${save}]`), "tooMany"],
      [footer(`(close) => [${cancel}, ...extras.map((one) => ${plain})]`), "tooMany"],
      [footer(`(close) => [h.div.class("row").children(${plain}, ${cancel}), ${save}]`), "tooMany"],
      [footer(`(close) => [${cancel}, ${plain}]`), "twoPlain"],
      [footer(`(close) => [${cancel}, ready ? ${save} : ${plain}]`), "twoPlain"],
      [footer(`(close) => [${save}, ${remove}]`), "twoMain"],
      [
        `${library}const rows = (close) => { const more = ${plain}; return [${cancel}, more, ${save}]; }; Sheet(h, { actions: rows });`,
        "tooMany",
      ],
      [
        `${library}const wrap = (key, button) => h.div.key(key).children(button).attr("a", ""); Dialog(h, { actions: (close) => [${cancel}, wrap("b", ${plain})] });`,
        "twoPlain",
      ],
      [
        `${library}function rows(close) { return [${cancel}, ${plain}, ${save}]; } Dialog(h, { actions: (close) => rows(close) });`,
        "tooMany",
      ],
      [
        view(
          "h.div.children(h.button.children(reset), h.div.children(dialog.close(h.button).children(label), h.button.children(save)))",
        ),
        "tooMany",
      ],
      [
        view(
          "h.div.children(some && h.div.children(options.map((one) => h.button.children(one))), h.button.children(save))",
        ).replaceAll("Dialog(h", "KitDrawer(h"),
        "tooMany",
      ],
    ].map(([code, messageId]) => ({
      code: code ?? "",
      filename,
      errors: [{ messageId: messageId ?? "" }],
    })),
    {
      code: footer(`(close) => [${cancel}, ${plain}, ${save}]`),
      filename: "apps/web/test/components/ui/dialog.cases.ts",
      errors: [{ messageId: "tooMany" }],
    },
  ],
});
