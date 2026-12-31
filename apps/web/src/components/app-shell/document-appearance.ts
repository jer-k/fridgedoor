import { DisplayColorScheme, DisplayPalette } from "@fridgedoor/domain/displays";
import { Effect, Stream } from "effect";
import { Component, Mount } from "effect/ui";

export const DocumentAppearance = Mount.makeStream(
  "DocumentAppearance",
  { args: { colorScheme: DisplayColorScheme, palette: DisplayPalette } },
  (node: HTMLElement, appearance, changes) =>
    Stream.unwrap(
      Effect.gen(function* () {
        const document = node.ownerDocument;
        const root = document.documentElement;
        const browser = document.defaultView;
        const media = browser?.matchMedia("(prefers-color-scheme: dark)");

        const chrome = Array.from(
          document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'),
          (element) => ({ element, initial: element.content }),
        );

        const initialTheme = root.getAttribute("data-theme");
        const initialPalette = root.getAttribute("data-palette");

        const set = (name: string, value: string | null) => {
          if (root.getAttribute(name) === value) return;

          if (value === null) root.removeAttribute(name);
          else root.setAttribute(name, value);
        };

        const updateChrome = () => {
          if (browser === null || chrome.length === 0) return;

          const color = browser.getComputedStyle(document.body).backgroundColor;

          for (const { element } of chrome) element.content = color;
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => media?.addEventListener("change", updateChrome)),
          () =>
            Effect.sync(() => {
              media?.removeEventListener("change", updateChrome);
              set("data-theme", initialTheme);
              set("data-palette", initialPalette);

              for (const { element, initial } of chrome) element.content = initial;
            }),
        );

        return Stream.concat(Stream.succeed(appearance), changes).pipe(
          Stream.tap(({ colorScheme, palette }) =>
            Effect.sync(() => {
              set("data-theme", colorScheme === "system" ? null : colorScheme);
              set("data-palette", palette === "orchard" ? null : palette);
              updateChrome();
            }),
          ),
          Stream.as(Component.noop),
        );
      }),
    ),
);
