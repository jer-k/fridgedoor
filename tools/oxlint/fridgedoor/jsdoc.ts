import type { ESTree, SourceCode } from "@oxlint/plugins";

export function leadingJsdoc(source: SourceCode, node: ESTree.Node) {
  const start =
    node.type === "ClassDeclaration" || node.type === "ClassExpression"
      ? (node.decorators[0] ?? node)
      : node;

  const comment = source.getCommentsBefore(start).at(-1);

  if (comment?.type !== "Block" || !comment.value.startsWith("*")) return undefined;

  const gap = source.text.slice(comment.end, start.start);

  return /^[^\S\r\n\u2028\u2029]*(?:(?:\r\n|[\r\n\u2028\u2029])[^\S\r\n\u2028\u2029]*)?$/u.test(gap)
    ? comment
    : undefined;
}
