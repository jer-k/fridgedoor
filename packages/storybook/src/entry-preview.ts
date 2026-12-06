import { presetArgsEnhancer } from "./args.ts";
import { presetDecorator, render, renderToCanvas } from "./render.ts";
import { argTypesEnhancer } from "./schema-arg-types.ts";

export { render, renderToCanvas };

/** Marks stories as rendered by the Effect UI renderer. */
export const parameters = { renderer: "effect-ui" };

/** Derives Controls from each story component's props Schema. */
export const argTypesEnhancers = [argTypesEnhancer];

/** Starts stories with presets from their preset's args. */
export const argsEnhancers = [presetArgsEnhancer];

/** Applies a newly chosen preset. */
export const decorators = [presetDecorator];
