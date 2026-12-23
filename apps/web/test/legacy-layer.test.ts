import { fileURLToPath } from "node:url";
import { createServer, type InlineConfig, preprocessCSS, resolveConfig } from "vite";
import { describe, expect, it } from "vitest";
import { legacyLayer } from "../legacy-layer.ts";

const root = fileURLToPath(new URL("..", import.meta.url));

const path = (relative: string) => fileURLToPath(new URL(relative, import.meta.url));

const inline: InlineConfig = {
  configFile: false,
  root,
  logLevel: "silent",
  plugins: [legacyLayer()],
};

const order = "@layer properties, legacy, theme, utilities;";

const transform = async (code: string, file: string) => {
  const config = await resolveConfig(inline, "build");
  const result = await preprocessCSS(code, path(file), config);

  return result.code.replace(/\s+/g, " ").trim();
};

describe("legacy layer", () => {
  it("puts a stylesheet's rules in one legacy layer below the library", async () => {
    const css = await transform(
      "a { color: red } @media print { a { color: blue } } @keyframes spin { to { rotate: 1turn } }",
      "../src/plain.css",
    );

    expect(css).toBe(
      `${order} @layer legacy { a { color: red } @media print { a { color: blue } } @keyframes spin { to { rotate: 1turn } } }`,
    );
  });

  it("wraps imported rules once, where they are inlined", async () => {
    const css = await transform(
      '@import "../carousel/base.css"; .after { color: red }',
      "../../../packages/components/src/lightbox/fixture.css",
    );

    expect(css.startsWith(`${order} @layer legacy {`)).toBe(true);
    expect(css).toContain("[data-carousel-root]");
    expect(css).toContain(".after { color: red }");
    expect(css).not.toContain("@import");
    expect(css.match(/@layer/g)).toHaveLength(2);
  });

  it("keeps layered and registered at-rules outside legacy", async () => {
    const property = '@property --x { syntax: "*"; inherits: false }';

    const css = await transform(
      `a { color: red } @layer utilities { b { color: blue } } ${property} i { color: red }`,
      "../src/plain.css",
    );

    expect(css).toBe(
      `${order} @layer legacy { a { color: red } } @layer utilities { b { color: blue } } ${property} @layer legacy { i { color: red } }`,
    );
  });

  it("only declares the order in the library's stylesheets", async () => {
    const css = await transform("a { color: red }", "../src/components/ui/fixture.css");

    expect(css).toBe(`${order} a { color: red }`);
  });

  it("treats the library's test fixtures as old CSS", async () => {
    const css = await transform("a { color: red }", "./components/ui/fixture.css");

    expect(css).toBe(`${order} @layer legacy { a { color: red } }`);
  });

  it("rejects what it can't keep below the library", async () => {
    await expect(
      transform('@import "https://example.com/x.css";', "../src/plain.css"),
    ).rejects.toThrow("wasn't inlined");

    await expect(
      transform("@media print { @layer utilities { a { color: red } } }", "../src/plain.css"),
    ).rejects.toThrow("sublayer");
  });

  it("layers CSS that a module imports as text", async () => {
    const server = await createServer({ ...inline, server: { middlewareMode: true, ws: false } });

    try {
      const file = path("../../../packages/components/src/pager/base.css");
      const result = await server.transformRequest(`/@fs${file}?inline`);

      expect(result?.code).toContain("@layer properties, legacy, theme, utilities;");
      expect(result?.code).toContain("@layer legacy {");
    } finally {
      await server.close();
    }
  });
});
