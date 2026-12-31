import { RuleTester } from "oxlint/plugins-dev";
import { it } from "vitest";
import { sheetEditorFiles } from "../../../../oxlint.config.ts";
import { expectListedFilesToViolate } from "./listed-files.ts";
import { noSheetImportsRule } from "./no-sheet-imports.ts";

const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

const filename = "apps/web/src/tasks/board.ts";

tester.run("fridgedoor/no-sheet-imports", noSheetImportsRule, {
  valid: [
    { filename, code: "import { Dialog } from '#components/ui/dialog';" },
    { filename, code: "import { sheet } from './sheet.ts';" },
    {
      filename: "apps/web/test/tasks/board.ts",
      code: "import { Sheet } from '#components/ui/sheet';",
    },
  ],
  invalid: [
    "import { Sheet as Editor } from '#components/ui/sheet';",
    "import * as Drawer from '../components/ui/sheet.ts';",
    "export { Sheet } from '../components/ui/sheet';",
    "export * from '#components/ui/sheet';",
    "import('../components/ui/../ui/sheet.ts?raw');",
    "import(`#components/ui/sheet`);",
    "type Part = import('#components/ui/sheet').SheetPart<string>;",
  ].map((code) => ({ filename, code, errors: [{ messageId: "deprecated" }] })),
});

it("keeps exceptions only for editors that still import Sheet", () => {
  expectListedFilesToViolate("fridgedoor/no-sheet-imports", sheetEditorFiles);
});
