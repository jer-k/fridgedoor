import { afterEach, expect, it, vi } from "vitest";
import { fetchModelFile, prepareWeights } from "../src/model-fetch.ts";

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

it("aborts a truncated weight before it can be reused or another file is fetched", async () => {
  const abort = vi.fn();
  const close = vi.fn();

  const getFileHandle = vi.fn().mockResolvedValue({
    getFile: async () => new File([], "incomplete.onnx"),
    createWritable: async () => new WritableStream({ abort, close }),
  });

  const request = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2, 3])));
  vi.stubGlobal("fetch", request);

  await expect(prepareWeights("https://example.test/", { getFileHandle }, vi.fn())).rejects.toThrow(
    "Incomplete download",
  );
  expect(request).toHaveBeenCalledTimes(1);
  expect(abort).toHaveBeenCalledTimes(1);
  expect(close).not.toHaveBeenCalled();
});

it("reuses complete 500M weights and serializes simultaneous model reads", async () => {
  const root = "https://example.test/pinned/";
  const request = vi.fn();
  const pending = Promise.withResolvers<ArrayBuffer>();

  const read = vi
    .fn()
    .mockReturnValueOnce(pending.promise)
    .mockImplementation(async () => new ArrayBuffer(1));

  const getFileHandle = vi.fn();

  for (const size of [229119140, 66734107, 47309344]) {
    const file = new File([], "saved.onnx");

    Object.defineProperty(file, "size", { value: size });
    file.arrayBuffer = read;
    getFileHandle.mockResolvedValueOnce({ getFile: async () => file });
  }

  vi.stubGlobal("fetch", request);
  const progress = vi.fn();
  const { load, release } = await prepareWeights(root, { getFileHandle }, progress);

  const responses = await Promise.all(
    ["embed_tokens_int8.onnx", "decoder_model_merged_q4.onnx", "vision_encoder_q4.onnx"].map(
      (name) => load(root + name),
    ),
  );

  const results = Promise.all(responses.map((response) => response.arrayBuffer()));

  await Promise.resolve();
  expect(read).toHaveBeenCalledTimes(1);
  pending.resolve(new ArrayBuffer(1));
  const buffers = await results;
  expect(buffers.map((buffer) => buffer.byteLength)).toEqual([1, 1, 1]);
  release();
  expect(buffers.map((buffer) => buffer.byteLength)).toEqual([0, 0, 0]);
  expect(read).toHaveBeenCalledTimes(3);
  expect(request).not.toHaveBeenCalled();
  expect(progress).toHaveBeenLastCalledWith("Starting model", 343162591);
});
