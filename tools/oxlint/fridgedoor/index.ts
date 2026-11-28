import { eslintCompatPlugin } from "@oxlint/plugins";

import { noInlineCommentsRule } from "./rules/no-inline-comments.ts";
import { requireExportJsdocRule } from "./rules/require-export-jsdoc.ts";

export default eslintCompatPlugin({
  meta: { name: "fridgedoor" },
  rules: {
    "no-inline-comments": noInlineCommentsRule,
    "require-export-jsdoc": requireExportJsdocRule,
  },
});
