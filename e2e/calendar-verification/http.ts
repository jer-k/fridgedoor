import { Schema } from "effect";
import type { Configuration } from "./config.ts";

const requestTimeout = 2500;

const refreshTimeout = 6000;

const maxJsonBytes = 1024 * 1024;

async function boundedBody(response: Response, maxBytes: number) {
  const declared = Number(response.headers.get("content-length"));

  if (declared > maxBytes) throw new Error("Response too large");

  if (!response.body) return Buffer.alloc(0);

  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;

  try {
    while (true) {
      const next = await reader.read();

      if (next.done) return Buffer.concat(chunks, bytes);

      bytes += next.value.byteLength;

      if (bytes > maxBytes) throw new Error("Response too large");

      chunks.push(next.value);
    }
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function approvedHttp(config: Configuration, deadline: AbortSignal) {
  const { origin, approvedBuild } = config;

  const read = async (url: URL, method: "GET" | "POST", maxBytes: number) => {
    if (url.origin !== origin || url.username || url.password) throw new Error("Unexpected origin");

    const request = new AbortController();

    try {
      const response = await fetch(url, {
        method,
        redirect: "error",
        signal: AbortSignal.any([
          request.signal,
          deadline,
          AbortSignal.timeout(method === "POST" ? refreshTimeout : requestTimeout),
        ]),
        headers: { "X-Fridgedoor-Build": approvedBuild },
      });

      const build = response.headers.get("X-Fridgedoor-Build");

      if (build !== approvedBuild) throw new Error("Unapproved response");

      return {
        status: response.status,
        contentType: response.headers.get("content-type") ?? "application/octet-stream",
        body: await boundedBody(response, maxBytes),
      };
    } finally {
      request.abort();
    }
  };

  const jsonResponse = async (path: string, method: "GET" | "POST") => {
    const { body, contentType, status } = await read(new URL(path, origin), method, maxJsonBytes);

    if (!contentType.startsWith("application/json")) throw new Error("Expected JSON");

    const decoded: unknown = JSON.parse(body.toString("utf8"));

    return { status, data: Schema.decodeUnknownSync(Schema.Json)(decoded) };
  };

  const json = async <A>(path: string, schema: Schema.Decoder<A>) => {
    const { status, data } = await jsonResponse(path, "GET");

    if (status !== 200) throw new Error("Unexpected HTTP status");

    return Schema.decodeSync(schema)(data);
  };

  return { read, json, jsonResponse };
}

export type ApprovedHttp = ReturnType<typeof approvedHttp>;
