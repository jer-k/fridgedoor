import {
  AutoModelForImageTextToText,
  AutoProcessor,
  RawImage,
  TextStreamer,
  env,
  type ProgressInfo,
} from "@huggingface/transformers";
import { fetchModelFile } from "./model-fetch.ts";

const modelId = "HuggingFaceTB/SmolVLM-256M-Instruct";

const revision = "d039ab0d4b9311b617e8ffec1d06c8464364aeb3";

export interface Request {
  image: string;
  prompt: string;
  device: "webgpu" | "wasm";
}

export type Report =
  | { phase: "loading"; bytes: number }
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

async function scan({ image, prompt, device }: Request) {
  const start = performance.now();
  const files = new Map<string, number>();
  let bytes = 0;
  let lastReport = 0;

  function progress(info: ProgressInfo) {
    if (info.status !== "progress") return;

    bytes += info.loaded - (files.get(info.file) ?? 0);
    files.set(info.file, info.loaded);

    if (performance.now() - lastReport > 100) {
      report({ phase: "loading", bytes });
      lastReport = performance.now();
    }
  }

  const options = { revision, progress_callback: progress };
  const processor = await AutoProcessor.from_pretrained(modelId, options);

  const model = await AutoModelForImageTextToText.from_pretrained(modelId, {
    ...options,
    device,
    dtype: "q4",
  });

  const ready = performance.now();

  report({ phase: "reading", bytes, loadMs: ready - start });

  const input = processor.apply_chat_template(
    [{ role: "user", content: [{ type: "image" }, { type: "text", text: prompt }] }],
    { add_generation_prompt: true, tokenize: false },
  );

  if (processor.image_processor) processor.image_processor.size = { longest_edge: 512 };

  const photo = await RawImage.read(image);
  const inputs = await processor(input, photo, { do_image_splitting: false });

  if (!processor.tokenizer) throw new Error("Model tokenizer is missing.");

  let text = "";

  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true,
    callback_function: (chunk) => {
      text += chunk;
      report({ phase: "generated", text });
    },
  });

  await model.generate({
    ...inputs,
    streamer,
    max_new_tokens: 128,
    do_sample: false,
    repetition_penalty: 1.15,
    no_repeat_ngram_size: 5,
  });

  report({ phase: "done", text: text.trim(), inferenceMs: performance.now() - ready });
}

self.onmessage = ({ data }: MessageEvent<Request>) => {
  scan(data).catch((cause) => {
    report({ phase: "failed", error: String(cause).slice(0, 400) });
  });
};
