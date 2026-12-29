import { View } from "effect/ui";
import type { Html } from "effect/ui/html";

const base =
  "box-border mx-auto my-0 flex w-full min-w-0 flex-col gap-sections pt-4 wrap-break-word";

const widths = {
  full: "",
  reading: "max-w-168",
};

export type PageWidth = keyof typeof widths;

export const pageWidths: ReadonlyArray<PageWidth> = ["full", "reading"];

export type PageOptions<Header, Children> = {
  /** One element drawn first, normally `PageHeader`, which holds the page's only `h1`. */
  readonly header: Header;
  readonly width?: PageWidth | undefined;
  readonly children: Children;
};

/**
 * The frame every page's content sits in: its header, then its sections and
 * cards, evenly spaced in one column. The app shell already draws the `main`
 * landmark, side padding and safe areas, so use one `Page` directly inside it.
 * A child wider than the page, such as a table, must scroll itself.
 */
export const Page = <
  M,
  const Header extends View.Content<M, any>,
  const Children extends View.Children<M>,
>(
  h: Html.H<M>,
  options: PageOptions<Header, Children>,
): View.Element<M, View.Requirements<Header> | View.Requirements<Children>> =>
  View.build(h.div.class(`${base} ${widths[options.width ?? "full"]}`), [
    options.header,
    options.children,
  ]);
