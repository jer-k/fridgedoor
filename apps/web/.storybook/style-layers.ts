import type { Decorator, Preview } from "@fridgedoor/storybook-effect-ui";

const defaultMode = "Layout + looks";

const modes = ["Headless", "Layout", defaultMode];

/** Registers optional styles for stories with a matching `parameters.styleLayers` entry. */
export function styleLayers({
  layouts,
  looks,
  fixtures,
}: {
  readonly layouts: Readonly<Record<string, string>>;
  readonly looks: ReadonlyArray<string>;
  readonly fixtures: ReadonlyArray<string>;
}): Required<Pick<Preview, "argsEnhancers" | "argTypesEnhancers">> & {
  decorators: Array<Decorator>;
} {
  const layoutByName = new Map(Object.entries(layouts));

  const defaults = [...Object.values(layouts), ...looks, ...fixtures].join("\n");
  const sheets = new WeakMap<Document, HTMLStyleElement>();

  return {
    argsEnhancers: [
      ({ parameters }) =>
        layoutByName.get(parameters["styleLayers"]) === undefined ? {} : { styles: defaultMode },
    ],
    argTypesEnhancers: [
      ({ parameters, argTypes }) =>
        layoutByName.get(parameters["styleLayers"]) === undefined
          ? argTypes
          : {
              ...argTypes,
              styles: { name: "styles", options: modes, control: { type: "select" } },
            },
    ],
    decorators: [
      (story, { args, parameters, canvasElement }) => {
        const layout = layoutByName.get(parameters["styleLayers"]);

        const css =
          layout === undefined
            ? defaults
            : args["styles"] === "Headless"
              ? ""
              : args["styles"] === "Layout"
                ? layout
                : [layout, ...looks, ...fixtures].join("\n");

        const document = canvasElement.ownerDocument;

        let sheet = sheets.get(document);

        if (sheet === undefined) {
          sheet = document.createElement("style");
          sheet.dataset["storyStyleLayers"] = "";
          document.head.append(sheet);
          sheets.set(document, sheet);
        }

        if (sheet.textContent !== css) sheet.textContent = css;

        return story();
      },
    ],
  };
}
