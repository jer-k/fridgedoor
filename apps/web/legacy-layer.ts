import { fileURLToPath } from "node:url";
import { type CSSOptions, normalizePath, type Plugin } from "vite";

/** The folder whose stylesheets are the component library's and stay as written. */
const library = normalizePath(fileURLToPath(new URL("./src/components/ui/", import.meta.url)));

/**
 * Every cascade layer the app uses, lowest first. Tailwind's `properties`
 * layer holds fallback defaults for old browsers, so it loses to everything.
 */
const layerOrder = "properties, legacy, theme, utilities";

type PostcssPlugin = Extract<
  NonNullable<Exclude<CSSOptions["postcss"], string>>["plugins"],
  ReadonlyArray<unknown>
>[number];

/**
 * Declares the layer order at the top of each stylesheet, since any of them can
 * load first, and moves the unlayered rules of those outside the library into
 * `legacy`. It runs on PostCSS's result, after `@import` inlining and Tailwind,
 * so each rule is wrapped once, where it ends up.
 */
const wrap: PostcssPlugin = {
  postcssPlugin: "fridgedoor-legacy-layer",
  OnceExit(root, { AtRule }) {
    const file = root.source?.input.file;

    if (file === undefined || !normalizePath(file).startsWith(library)) {
      let layer: InstanceType<typeof AtRule> | undefined;

      for (const node of root.nodes.slice()) {
        if (node.type === "atrule") {
          if (node.name === "import") {
            throw node.error("legacy-layer: an @import that wasn't inlined would stay unlayered");
          }

          if (node.name === "layer" || node.name === "property") {
            layer = undefined;
            continue;
          }
        }

        if (node.type === "atrule" || node.type === "rule") {
          node.walkAtRules("layer", (nested) => {
            throw nested.error("legacy-layer: a nested @layer would become a sublayer of legacy");
          });
        }

        if (layer === undefined) {
          layer = new AtRule({ name: "layer", params: "legacy", nodes: [] });
          node.before(layer);
        }

        layer.append(node);
      }
    }

    root.prepend(new AtRule({ name: "layer", params: layerOrder }));
  },
};

/**
 * Puts the app's and packages' stylesheets in a cascade layer below the
 * component library, so library utilities win over the older rules.
 */
export const legacyLayer = (): Plugin => ({
  name: "fridgedoor-legacy-layer",
  config: () => ({ css: { postcss: { plugins: [wrap] } } }),
});
