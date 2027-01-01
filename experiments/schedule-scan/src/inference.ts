import {
  AutoModelForImageTextToText,
  AutoProcessor,
  RawImage,
  TextStreamer,
  env,
  type ProgressInfo,
} from "@huggingface/transformers";
import { trained } from "./phone-model.ts";
import { runtimePaths } from "./runtime-paths.ts";
import { fetchModelFile, prepareWeights } from "./model-fetch.ts";

const models = {
  "256m": {
    modelId: "HuggingFaceTB/SmolVLM-256M-Instruct",
    revision: "d039ab0d4b9311b617e8ffec1d06c8464364aeb3",
  },
  "500m": {
    modelId: "HuggingFaceTB/SmolVLM-500M-Instruct",
    revision: trained?.digest ?? "753c1752602b5e739af7a7fa6947a635051897a3",
  },
};

export interface Request {
  engine: keyof typeof models;
  tiled: boolean;
  image: string;
  prompt: string;
  device: "webgpu" | "wasm";
}

export type Report =
  | { phase: "loading"; bytes: number; stage: string }
  | { phase: "reading"; bytes: number; loadMs: number }
  | { phase: "generated"; text: string }
  | { phase: "done"; text: string; inferenceMs: number }
  | { phase: "failed"; error: string };

function report(message: Report) {
  self.postMessage(message);
}

env.allowLocalModels = false;

env.fetch = fetchModelFile;

if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;

async function scan({ engine, tiled, image, prompt, device }: Request) {
  const { modelId, revision } = models[engine];
  const start = performance.now();
  const files = new Map<string, number>();
  let bytes = 0;
  let lastReport = 0;
  let lastStage = "";

  function loading(stage: string, count: number) {
    bytes = count;

    if (stage !== lastStage || performance.now() - lastReport > 150) {
      report({ phase: "loading", bytes, stage });
      lastReport = performance.now();
      lastStage = stage;
    }
  }

  function progress(info: ProgressInfo) {
    if (info.status !== "progress") return;

    bytes += info.loaded - (files.get(info.file) ?? 0);
    files.set(info.file, info.loaded);

    loading("Loading model", bytes);
  }

  const large = engine === "500m";
  const wasm = env.backends.onnx.wasm;

  if (large && wasm && wasm.wasmPaths instanceof Object) {
    wasm.wasmPaths = runtimePaths(
      wasm.wasmPaths,
      device,
      "Suspending" in WebAssembly && "promising" in WebAssembly,
    );
  }

  const local = large && trained;

  if (local) {
    env.remoteHost = self.location.origin + "/";
    env.remotePathTemplate = "model/" + revision + "/";
  }

  const options = { revision, progress_callback: progress };
  const processor = await AutoProcessor.from_pretrained(modelId, options);

  const storage = large
    ? await navigator.storage?.getDirectory?.().catch(() => undefined)
    : undefined;

  const staged =
    storage &&
    "FileSystemFileHandle" in globalThis &&
    "createWritable" in FileSystemFileHandle.prototype;

  let weights: Awaited<ReturnType<typeof prepareWeights>> | undefined;

  if (staged) {
    const directory = await storage.getDirectoryHandle("schedule-scan-" + revision, {
      create: true,
    });

    const processorBytes = bytes;

    env.useBrowserCache = false;
    weights = await prepareWeights(
      local
        ? env.remoteHost + "model/" + revision + "/onnx/"
        : "https://huggingface.co/" + modelId + "/resolve/" + revision + "/onnx/",
      directory,
      (stage, loaded) => loading(stage, processorBytes + loaded),
    );
    env.fetch = weights.load;
    loading("Opening model files", bytes);
  }

  const model = await AutoModelForImageTextToText.from_pretrained(modelId, {
    revision,
    device,
    ...(!staged && { progress_callback: progress }),
    ...(large
      ? {
          session_options: {
            graphOptimizationLevel: "disabled" as const,
            extra: { session: { disable_prepacking: "1" } },
          },
          dtype: {
            embed_tokens: "int8",
            vision_encoder: "q4",
            decoder_model_merged: "q4",
          } as const,
        }
      : { dtype: "q4" as const }),
  });

  weights?.release();
  const ready = performance.now();

  if (large) loading("Preparing image", bytes);
  else report({ phase: "reading", bytes, loadMs: ready - start });

  const input = processor.apply_chat_template(
    [{ role: "user", content: [{ type: "image" }, { type: "text", text: prompt }] }],
    { add_generation_prompt: true, tokenize: false },
  );

  if (processor.image_processor)
    processor.image_processor.size = tiled ? { height: 1024, width: 1024 } : { longest_edge: 512 };

  const photo = await RawImage.read(image);
  const inputs = await processor(input, photo, { do_image_splitting: tiled });

  if (!processor.tokenizer) throw new Error("Model tokenizer is missing.");

  let text = "";

  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true,
    callback_function: (chunk) => {
      text += chunk;
      report({ phase: "generated", text });
    },
  });

  if (large) report({ phase: "reading", bytes, loadMs: ready - start });

  await model.generate({
    ...inputs,
    streamer,
    max_new_tokens: 1024,
    do_sample: false,
  });

  report({ phase: "done", text: text.trim(), inferenceMs: performance.now() - ready });
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  scan(data).catch((cause) => {
    report({ phase: "failed", error: String(cause).slice(0, 400) });
  });
};
