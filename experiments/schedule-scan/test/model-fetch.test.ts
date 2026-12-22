import { afterEach, expect, it, vi } from "vitest";
import { fetchModelFile } from "../src/model-fetch.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("omits the Preview referrer and preserves model metadata range requests", async () => {
  const request = vi.fn().mockResolvedValue(new Response());
  const url = "https://huggingface.co/example/config.json";
  const headers = new Headers({ Range: "bytes=0-0" });

  vi.stubGlobal("fetch", request);
  await fetchModelFile(url, { headers, cache: "no-store" });
  expect(request).toHaveBeenCalledWith(url, {
    headers,
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
});

it("identifies the failed download when Safari only reports Load failed", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Load failed")));
  await expect(
    fetchModelFile("https://huggingface.co/example/preprocessor_config.json"),
  ).rejects.toThrow(
    "Could not download preprocessor_config.json from Hugging Face. TypeError: Load failed",
  );
});
