/** Returns the length of the leading run that fits, including space for the counter when needed. */
export function fitOverflowItems(
  widths: readonly number[],
  available: number,
  gap: number,
  counterWidth: number,
): number {
  const limit = available + 0.000001;
  const all = widths.reduce((sum, width) => sum + width, Math.max(0, widths.length - 1) * gap);

  if (all <= limit) return widths.length;

  let used = counterWidth;
  let visible = 0;

  for (const width of widths) {
    used += width + gap;

    if (used > limit) break;
    visible += 1;
  }

  return visible;
}
