import { Match } from "effect";
import { View } from "effect/ui";
import type { Html } from "effect/ui/html";
import "./skeleton.css";

/** The shape of the content a skeleton stands in for. */
export type SkeletonKind = "text" | "rows" | "block";

/** Every skeleton shape, for showcases and controls. */
export const skeletonKinds: ReadonlyArray<SkeletonKind> = ["text", "rows", "block"];

/**
 * What is loading and what it will look like. `count` is the number of lines
 * or rows, 3 unless given. A block is always one box.
 */
export type SkeletonOptions =
  | {
      /** What a screen reader hears, such as "Loading chores". */
      readonly label: string;
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- `shape` is the option's public name
      readonly shape: "text" | "rows";
      readonly count?: number | undefined;
    }
  | {
      /** What a screen reader hears, such as "Loading recipe picture". */
      readonly label: string;
      // oxlint-disable-next-line anti-slop/no-shape-in-symbol-names -- `shape` is the option's public name
      readonly shape: "block";
      readonly count?: never;
    };

const lineWidths = ["w-full", "w-11/12", "w-full", "w-5/6"];

const rowWidths = [
  { title: "w-1/2", detail: "w-1/3" },
  { title: "w-2/3", detail: "w-2/5" },
  { title: "w-2/5", detail: "w-1/4" },
];

const bar = <M>(h: Html.H<M>, line: string, width: string) =>
  h.span
    .class(`box-border flex h-lh py-1 ${line}`)
    .children(h.span.class(`rounded-pill bg-fill ${width}`));

const lines = <M>(h: Html.H<M>, count: number) =>
  Array.from({ length: count }, (_, index) =>
    bar(
      h,
      "text-body",
      index === count - 1 ? "w-3/5" : (lineWidths[index % lineWidths.length] ?? "w-full"),
    ),
  );

const rows = <M>(h: Html.H<M>, count: number) =>
  Array.from({ length: count }, (_, index) => {
    const widths = rowWidths[index % rowWidths.length];

    return h.div
      .class(
        "box-border flex min-h-target items-center gap-3 border-0 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0",
      )
      .children(
        h.span.class("size-6 shrink-0 rounded-pill bg-fill"),
        h.span
          .class("flex min-w-0 flex-1 flex-col")
          .children(
            bar(h, "text-body", widths?.title ?? "w-1/2"),
            bar(h, "text-caption", widths?.detail ?? "w-1/3"),
          ),
      );
  });

/**
 * A quiet placeholder where content is still loading, so the page doesn't jump
 * when it arrives. A screen reader hears only `label`. Use it for a first load,
 * not while refreshing content that is already on screen.
 */
export const Skeleton = <M>(h: Html.H<M>, options: SkeletonOptions): View.Element<M> => {
  const count = options.count ?? 3;

  const standIns = Match.value(options.shape).pipe(
    Match.when("block", () => h.div.class("h-32 w-full rounded-card bg-fill")),
    Match.when("rows", () => rows(h, count)),
    Match.when("text", () => lines(h, count)),
    Match.exhaustive,
  );

  const root = h.div.attr("role", "status").class("relative box-border w-full min-w-0");

  return View.build(root, [
    h.span.class("sr-only").children(options.label),
    h.div.class("fd-ui-skeleton-pulse").attr("aria-hidden", "true").children(standIns),
  ]);
};
