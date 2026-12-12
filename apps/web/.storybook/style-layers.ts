import type { Decorator, Preview } from "@fridgedoor/storybook-effect-ui";

const defaultMode = "Base + default";

const modes = ["Headless", "Base", defaultMode];

/** Registers optional styles for stories with a matching `parameters.styleLayers` entry. */
export function styleLayers({
  bases,
  themes,
  fixtures,
}: {
  readonly bases: Readonly<Record<string, string>>;
  readonly themes: Readonly<Record<string, string>>;
  readonly fixtures: ReadonlyArray<string>;
}): Required<Pick<Preview, "argsEnhancers" | "argTypesEnhancers">> & {
  decorators: Array<Decorator>;
} {
  const baseByName = new Map(Object.entries(bases));

  const defaults = [...Object.values(bases), ...Object.values(themes), ...fixtures].join("\n");
  const sheets = new WeakMap<Document, HTMLStyleElement>();

  return {
    argsEnhancers: [
      ({ parameters }) =>
        baseByName.get(parameters["styleLayers"]) === undefined ? {} : { styles: defaultMode },
    ],
    argTypesEnhancers: [
      ({ parameters, argTypes }) =>
        baseByName.get(parameters["styleLayers"]) === undefined
          ? argTypes
          : {
              ...argTypes,
              styles: { name: "styles", options: modes, control: { type: "select" } },
            },
    ],
    decorators: [
      (story, { args, parameters, canvasElement }) => {
        const name = parameters["styleLayers"];
        const base = baseByName.get(name);

        const css =
          base === undefined
            ? defaults
            : args["styles"] === "Headless"
              ? ""
              : args["styles"] === "Base"
                ? base
                : [base, themes[name], ...fixtures].join("\n");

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
