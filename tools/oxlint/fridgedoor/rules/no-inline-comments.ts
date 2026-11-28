import { defineRule } from "@oxlint/plugins";

import type { ESTree } from "@oxlint/plugins";
import { leadingJsdoc } from "../jsdoc.ts";

const toolDirective =
  /^(?:(?:oxlint|eslint)-(?:disable(?:-next-line|-line)?|enable)|eslint|global(?:s)?|exported|@ts-(?:expect-error|ignore|nocheck|check)|@vitest-environment(?:-options)?|@jsx(?:ImportSource|Runtime|Frag)?|@vite-ignore|[@#]__(?:PURE|NO_SIDE_EFFECTS)__)(?=[:\s]|$)/u;

const sourceDirective = /^[#@]\s*(?:sourceMappingURL|sourceURL)=/u;

const tripleSlashDirective = /^\/\s*<(?:reference|amd-module|amd-dependency)\s+[^>]+\/>\s*$/u;

const safetyRationale = /^SAFETY\s*:\s*\S/u;

export const noInlineCommentsRule = defineRule({
  meta: {
    type: "problem",
    docs: { description: "Allow only declaration JSDoc, tool directives and safety rationales." },
    messages: {
      inlineComment: "Remove this comment or document the rationale in declaration JSDoc.",
    },
  },
  create(context) {
    const documented = new Set<number>();

    const allowJsdoc = (node: ESTree.Node) => {
      const comment = leadingJsdoc(context.sourceCode, node);

      if (comment !== undefined) documented.add(comment.start);
    };

    return {
      VariableDeclaration: allowJsdoc,
      FunctionDeclaration: allowJsdoc,
      TSDeclareFunction: allowJsdoc,
      ClassDeclaration: allowJsdoc,
      TSTypeAliasDeclaration: allowJsdoc,
      TSInterfaceDeclaration: allowJsdoc,
      TSEnumDeclaration: allowJsdoc,
      TSModuleDeclaration: allowJsdoc,
      ExportNamedDeclaration: allowJsdoc,
      ExportDefaultDeclaration: allowJsdoc,
      ExportAllDeclaration: allowJsdoc,
      MethodDefinition: allowJsdoc,
      PropertyDefinition: allowJsdoc,
      AccessorProperty: allowJsdoc,
      Property: allowJsdoc,
      TSPropertySignature: allowJsdoc,
      TSMethodSignature: allowJsdoc,
      TSIndexSignature: allowJsdoc,
      TSCallSignatureDeclaration: allowJsdoc,
      TSConstructSignatureDeclaration: allowJsdoc,
      TSEnumMember: allowJsdoc,
      "Program:exit"() {
        for (const comment of context.sourceCode.getAllComments()) {
          if (documented.has(comment.start)) continue;

          if (comment.type === "Shebang" && comment.start === 0) continue;

          if (comment.type === "Line" && tripleSlashDirective.test(comment.value)) continue;

          const value = comment.value.replace(/^\s*(?:\*\s*)?/u, "");

          if (
            toolDirective.test(value) ||
            sourceDirective.test(value) ||
            safetyRationale.test(value)
          )
            continue;

          context.report({ node: comment, messageId: "inlineComment" });
        }
      },
    };
  },
});
