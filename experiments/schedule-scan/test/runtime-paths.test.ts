import { expect, it } from "vitest";
import { runtimePaths } from "../src/runtime-paths.ts";

const base = "https://example.test/onnxruntime-web@pinned/dist/ort-wasm-simd-threaded";

const paths = { mjs: base + ".asyncify.mjs", wasm: new URL(base + ".asyncify.wasm") };

it("pairs the JSPI module with its matching WebGPU binary only on supported browsers", () => {
  expect(runtimePaths(paths, "webgpu", true)).toEqual({
    mjs: base + ".jspi.mjs",
    wasm: base + ".jspi.wasm",
  });
  expect(runtimePaths(paths, "webgpu", false)).toBe(paths);
  const custom = { ...paths, wasm: "custom.wasm" };
  expect(runtimePaths(custom, "webgpu", true)).toBe(custom);
});

it("uses the smaller CPU runtime even without JSPI", () => {
  expect(runtimePaths(paths, "wasm", false)).toEqual({ mjs: base + ".mjs", wasm: base + ".wasm" });
});
