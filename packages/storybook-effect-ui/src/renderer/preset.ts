import { fileURLToPath } from "node:url";

/** Adds the Effect UI renderer's preview annotations to the preview. */
export const previewAnnotations = (input: ReadonlyArray<string> = []): Array<string> => [
  ...input,
  fileURLToPath(import.meta.resolve("@fridgedoor/storybook-effect-ui/entry-preview")),
];
