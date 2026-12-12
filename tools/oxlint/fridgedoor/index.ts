import { eslintCompatPlugin } from "@oxlint/plugins";

import { noInlineCommentsRule } from "./rules/no-inline-comments.ts";
import { noPackageColorLiteralsRule } from "./rules/no-package-color-literals.ts";
import { noPackageUiImportsRule } from "./rules/no-package-ui-imports.ts";
import { requireExportJsdocRule } from "./rules/require-export-jsdoc.ts";

export default eslintCompatPlugin({
  meta: { name: "fridgedoor" },
  rules: {
    "no-inline-comments": noInlineCommentsRule,
    "no-package-color-literals": noPackageColorLiteralsRule,
    "no-package-ui-imports": noPackageUiImportsRule,
    "require-export-jsdoc": requireExportJsdocRule,
  },
});
