/** Keep both runtime files on the version pinned by Transformers.js. CPU needs no WebGPU bridge. */
export function runtimePaths(
  paths: { mjs?: string | URL; wasm?: string | URL },
  device: "wasm" | "webgpu",
  supportsJspi: boolean,
) {
  if (device === "webgpu" && !supportsJspi) return paths;

  const mjs = paths.mjs?.toString();
  const wasm = paths.wasm?.toString();

  if (!mjs?.endsWith(".asyncify.mjs") || !wasm?.endsWith(".asyncify.wasm")) return paths;

  const suffix = device === "webgpu" ? ".jspi." : ".";

  return {
    mjs: mjs.replace(".asyncify.", suffix),
    wasm: wasm.replace(".asyncify.", suffix),
  };
}
