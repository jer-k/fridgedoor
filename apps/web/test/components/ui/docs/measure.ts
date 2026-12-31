import { Effect, Queue, Stream } from "effect";
import { Mount } from "effect/ui";

const px = (n: number) => `${Number(n.toFixed(2))}px`;

const linear = (channel: number) => {
  const c = channel / 255;

  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Resolve light-dark(), color-mix() and translucent fills on their actual base. */
const paint = (context: CanvasRenderingContext2D, ...layers: string[]) => {
  context.clearRect(0, 0, 1, 1);

  for (const layer of layers) {
    context.fillStyle = layer;
    context.fillRect(0, 0, 1, 1);
  }

  const [r = 0, g = 0, b = 0, a = 0] = context.getImageData(0, 0, 1, 1).data;

  return {
    hex:
      "#" +
      (a === 255 ? [r, g, b] : [r, g, b, a]).map((n) => n.toString(16).padStart(2, "0")).join(""),
    luminance: 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b),
  };
};

const read = (root: HTMLElement, ctx: CanvasRenderingContext2D) => {
  const values: Record<string, string> = {};
  const all = (selector: string) => root.querySelectorAll<HTMLElement>(selector);

  for (const node of all("[data-size]"))
    values[String(node.dataset.size)] = px(parseFloat(getComputedStyle(node).width));

  for (const node of all("[data-type]")) {
    const css = getComputedStyle(node);
    values[String(node.dataset.type)] =
      `${css.fontFamily.split(",")[0]} ${css.fontWeight} · ${css.fontSize} / ${css.lineHeight} · ${css.letterSpacing} tracking`;
  }

  for (const node of all("[data-corner]")) {
    const radius = getComputedStyle(node).borderTopLeftRadius;
    values[String(node.dataset.corner)] = node.dataset.corner === "pill" ? "fully round" : radius;
  }

  for (const node of all("[data-swatch]")) {
    const name = String(node.dataset.swatch);
    const { color, backgroundColor } = getComputedStyle(node);
    const base = getComputedStyle(node.parentElement ?? root).backgroundColor;
    const bg = paint(ctx, base, backgroundColor).luminance;
    const fg = paint(ctx, base, backgroundColor, color).luminance;
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    values["hex-" + name] = paint(
      ctx,
      node.hasAttribute("data-foreground") ? color : backgroundColor,
    ).hex;
    values["ratio-" + name] = `${ratio.toFixed(2)}∶1`;
  }

  for (const node of all("[data-shadow]"))
    values["shadow-" + node.dataset.shadow] = getComputedStyle(node).boxShadow.replaceAll(
      "rgba(0, 0, 0, 0) 0px 0px 0px 0px, ",
      "",
    );

  for (const node of all("[data-duration]"))
    values["duration-" + node.dataset.duration] =
      `${parseFloat(getComputedStyle(node).transitionDuration) * 1000}ms`;
  const checkbox = root.querySelector(".fd-check-area");

  if (checkbox) values.checkTarget = px(checkbox.getBoundingClientRect().width);

  const frame = root.querySelector(".fd-measure");
  const card = frame?.querySelector("section");
  const action = card?.querySelector("button");
  const content = card?.lastElementChild;

  if (frame && card && action && content) {
    const css = getComputedStyle(card);
    const rect = frame.getBoundingClientRect();
    const button = action.getBoundingClientRect();
    const body = content.getBoundingClientRect();
    values.gutter = px(parseFloat(getComputedStyle(frame).paddingLeft));
    values.padding = px(parseFloat(css.paddingLeft));
    values.gap = px(parseFloat(css.rowGap));
    values.edge = css.borderLeftWidth;
    values.radius = css.borderTopLeftRadius;
    values.left = px(button.left - rect.left);
    values.top = px(button.top - rect.top);
    values.padTop = px(
      card.getBoundingClientRect().top - rect.top + parseFloat(css.borderTopWidth),
    );
    values.target = px(button.height);
    values.targetWidth = px(button.width);
    const style = getComputedStyle(action);
    values.face = px(
      button.height - parseFloat(style.borderTopWidth) - parseFloat(style.borderBottomWidth),
    );
    const icon = action.querySelector("svg");

    if (icon) values.glyph = px(icon.getBoundingClientRect().width);
    values.gapTop = px(body.top - rect.top - parseFloat(css.rowGap));
  }

  return values;
};

/** Watch the specimen, including toolbar changes that don't change its size. */
export const Measure = Mount.makeStream("MeasureFoundations", {}, (root: HTMLDivElement) =>
  Stream.callback<Record<string, string>>((queue) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });

        const refresh = () => {
          if (ctx) Queue.offerUnsafe(queue, read(root, ctx));
        };

        const resize = new ResizeObserver(refresh);
        resize.observe(root);
        const card = root.querySelector(".fd-measure section");

        if (card) resize.observe(card);
        const toolbar = new MutationObserver(refresh);
        toolbar.observe(root.closest(".effect-story") ?? root, {
          attributes: true,
          attributeFilter: ["data-theme", "data-density", "data-palette"],
        });
        const scheme = window.matchMedia("(prefers-color-scheme: dark)");
        scheme.addEventListener("change", refresh);
        window.addEventListener("resize", refresh);

        return () => {
          resize.disconnect();
          toolbar.disconnect();
          scheme.removeEventListener("change", refresh);
          window.removeEventListener("resize", refresh);
        };
      }),
      (stop) => Effect.sync(stop),
    ),
  ),
);
