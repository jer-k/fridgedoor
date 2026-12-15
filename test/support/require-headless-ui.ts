if (typeof document !== "undefined") {
  throw new Error(
    "DOM tests require file isolation. Exclude this file from the headless UI test globs in vitest.config.ts so it runs in the isolated project.",
  );
}
