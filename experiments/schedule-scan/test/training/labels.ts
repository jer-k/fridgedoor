import { Schema } from "effect";
import type { Pair } from "./pairs.ts";

const Box = Schema.Struct({
  left: Schema.Int,
  top: Schema.Int,
  right: Schema.Int,
  bottom: Schema.Int,
});

const Label = Schema.Struct({
  id: Schema.String,
  width: Schema.Int,
  height: Schema.Int,
  regions: Schema.Array(Schema.Struct({ date: Box, title: Box, canceled: Schema.Boolean })),
});

export const decodeLabel = Schema.decodeSync(Schema.fromJsonString(Label));

/** A pair is positive when both OCR centers land in the same active event's boxes. */
export function trainingSamples(label: typeof Label.Type, pairs: readonly Pair[]) {
  const scale = Math.min(1, 1024 / Math.max(label.width, label.height));

  function inside(box: typeof Box.Type, token: Pair["date"]) {
    const x = (token.x0 + token.x1) / (2 * scale);
    const y = (token.y0 + token.y1) / (2 * scale);

    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  }

  return pairs.map(({ features, date, title }) => ({
    features,
    active: label.regions.some(
      (row) => !row.canceled && inside(row.date, date) && inside(row.title, title),
    ),
  }));
}
