import { eslintCompatPlugin } from "@oxlint/plugins";

import { dialogFooterButtonsRule } from "./rules/dialog-footer-buttons.ts";
import { noArbitraryTailwindRule } from "./rules/no-arbitrary-tailwind.ts";
import { noInlineCommentsRule } from "./rules/no-inline-comments.ts";
import { noKitControlsRule } from "./rules/no-kit-controls.ts";
import { noLibraryRestyleRule } from "./rules/no-library-restyle.ts";
import { noPackageColorLiteralsRule } from "./rules/no-package-color-literals.ts";
import { noPackageUiImportsRule } from "./rules/no-package-ui-imports.ts";
import { noRawControlsRule } from "./rules/no-raw-controls.ts";
import { noSheetImportsRule } from "./rules/no-sheet-imports.ts";
import { requireExportJsdocRule } from "./rules/require-export-jsdoc.ts";

export default eslintCompatPlugin({
  meta: { name: "fridgedoor" },
  rules: {
    "dialog-footer-buttons": dialogFooterButtonsRule,
    "no-arbitrary-tailwind": noArbitraryTailwindRule,
    "no-inline-comments": noInlineCommentsRule,
    "no-kit-controls": noKitControlsRule,
    "no-library-restyle": noLibraryRestyleRule,
    "no-package-color-literals": noPackageColorLiteralsRule,
    "no-package-ui-imports": noPackageUiImportsRule,
    "no-raw-controls": noRawControlsRule,
    "no-sheet-imports": noSheetImportsRule,
    "require-export-jsdoc": requireExportJsdocRule,
  },
});
