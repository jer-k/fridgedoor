import { trained } from "./phone-model.ts";

/** Hugging Face returned 404 when the browser sent the workers.dev Preview as the referrer. */
export async function fetchModelFile(url: string | URL, init?: RequestInit) {
  try {
    return await fetch(url, { ...init, referrerPolicy: "no-referrer" });
  } catch (cause) {
    const filename = new URL(url).pathname.split("/").at(-1);

    throw new Error(
      `Could not download ${filename} from ${new URL(url).hostname === "huggingface.co" ? "Hugging Face" : "the model server"}. ${String(cause)}`,
      {
        cause,
      },
    );
  }
}

/** Byte sizes for the selected 500M decoder and its two frozen ONNX files. */
const weights = [
  ["decoder_model_merged_q4.onnx", "decoder", trained?.bytes ?? 229119140],
  ["vision_encoder_q4.onnx", "vision", 66734107],
  ["embed_tokens_int8.onnx", "tokens", 47309344],
] as const;

/**
 * Finish network transfers before ONNX starts. A writable commits on close.
 * Interrupted scans can reuse complete files without retaining their contents
 * in JavaScript or duplicating them in the Transformers response cache.
 * Transformers calls arrayBuffer() on all responses concurrently. Read from
 * each File directly, one at a time, to avoid extra WebKit response buffers.
 */
export async function prepareWeights(
  base: string,
  directory: Pick<FileSystemDirectoryHandle, "getFileHandle">,
  progress: (stage: string, bytes: number) => void,
) {
  const files = new Map<string, { file: File; part: string }>();
  let bytes = 0;

  for (const [name, part, size] of weights) {
    const url = base + name;
    const handle = await directory.getFileHandle(name, { create: true });
    let file = await handle.getFile();

    if (file.size !== size) {
      const stage = "Downloading " + part;
      progress(stage, bytes);
      const response = await fetchModelFile(url, { cache: "no-store" });

      if (response.status !== 200 || !response.body)
        throw new Error("Could not download " + name + " (" + response.status + ").");

      let received = 0;

      const meter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          progress(stage, bytes + received);
          controller.enqueue(chunk);
        },
        flush() {
          if (received !== size) throw new Error("Incomplete download of " + name + ".");
        },
      });

      await response.body.pipeThrough(meter).pipeTo(await handle.createWritable());
      file = await handle.getFile();
    }

    if (file.size !== size) throw new Error("Could not save " + name + ".");
    files.set(url, { file, part });
    bytes += file.size;
    progress("Saved " + part, bytes);
  }

  const buffers: ArrayBuffer[] = [];
  let previous = Promise.resolve();
  let remaining = files.size;

  async function load(url: string | URL, init?: RequestInit) {
    const weight = files.get(String(url));

    if (!weight) return fetchModelFile(url, init);

    const { file, part } = weight;

    class WeightResponse extends Response {
      override async arrayBuffer() {
        const wait = previous;
        const next = Promise.withResolvers<void>();
        previous = next.promise;
        await wait;

        try {
          progress("Loading " + part, bytes);
          const buffer = await file.arrayBuffer();
          buffers.push(buffer);

          remaining -= 1;

          if (remaining === 0) progress("Starting model", bytes);

          return buffer;
        } finally {
          next.resolve();
        }
      }
    }

    return new WeightResponse(file);
  }

  /** ONNX has copied the weights into its own heap after all three sessions open. */
  function release() {
    for (const buffer of buffers) {
      if (buffer.byteLength) buffer.transfer?.(0);
    }

    buffers.length = 0;
  }

  return { load, release };
}
