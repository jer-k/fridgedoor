const guides = new Map([
  ["foundations.md", "foundations"],
  ["card.md", "app-components-ui-card"],
  ["segmented-control.md", "library-actions-segmented-control"],
]);

const base = "https://github.com/jer-k/fridgedoor/blob/main/docs/design-system/";

/** Keep navigation in this Storybook build and resolve file links from the original guide. */
export const spec = (source: string) => {
  const markdown = source.replace(/\]\(([^)]+)\)/gu, (_, href: string) => {
    const guide = guides.get(href);

    return guide === undefined
      ? `](${new URL(href, base).href})`
      : `](./?path=/docs/${guide}--guide)`;
  });

  const split = markdown.indexOf("\n## ");

  if (split < 0) throw new Error("A guide needs a level-two heading after the introduction.");

  return { intro: markdown.slice(0, split), details: markdown.slice(split) };
};
