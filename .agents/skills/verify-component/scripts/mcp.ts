import { setTimeout } from "node:timers/promises";

type ReadTool =
  | "list_sessions"
  | "list_instances"
  | "list_entries"
  | "get_entry"
  | "get_chain"
  | "get_state"
  | "diff_state"
  | "count_entries"
  | "find_instances";

interface ReadArguments {
  session?: string | undefined;
  instance?: number | undefined;
  seq?: number | undefined;
  at?: number | undefined;
  after?: number | undefined;
  limit?: number | undefined;
  tag?: string | undefined;
  field?: { name: string; value: string | number | boolean } | undefined;
  selector?: string | undefined;
}

type Params =
  | {
      protocolVersion: string;
      capabilities: Record<never, never>;
      clientInfo: { name: string; version: string };
    }
  | { name: ReadTool; arguments: ReadArguments };

interface RpcResponse {
  id?: number;
  error?: { message: string };
  result?: {
    protocolVersion?: string;
    isError?: boolean;
    content?: { text?: string }[];
    structuredContent?: { result: object };
  };
}

export interface Session {
  session: string;
  app: string;
  connected: boolean;
  first?: number;
  last?: number;
}

async function rpcResponse(response: Response, id: number): Promise<RpcResponse> {
  if (response.headers.get("content-type")?.includes("application/json")) return response.json();

  const reader = response.body?.pipeThrough(new TextDecoderStream()).getReader();

  if (!reader) throw new Error("Expected an MCP response body");

  let buffer = "";

  try {
    for (;;) {
      const chunk = await reader.read();

      if (chunk.done) throw new Error("MCP stream ended before response " + id);
      buffer += chunk.value;
      const events = buffer.split(/\r?\n\r?\n/u);
      buffer = events.pop() ?? "";

      for (const event of events) {
        const data = event
          .split(/\r?\n/u)
          .flatMap((line) => (line.startsWith("data:") ? [line.slice(5).trimStart()] : []))
          .join("\n");

        if (!data) continue;
        const message: RpcResponse = JSON.parse(data);

        if (message.id === id) return message;
      }
    }
  } finally {
    await reader.cancel();
  }
}

export async function connectMcp(port: number) {
  const url = `http://127.0.0.1:${port}/mcp`;

  const headers = new Headers({
    accept: "application/json, text/event-stream",
    "content-type": "application/json",
  });

  let nextId = 0;

  const request = async (method: string, params?: Params, notification = false) => {
    const id = notification ? undefined : ++nextId;

    const response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok)
      throw new Error(`MCP ${method}: HTTP ${response.status} ${await response.text()}`);
    const session = response.headers.get("mcp-session-id");

    if (session) headers.set("mcp-session-id", session);

    if (id === undefined) return undefined;

    const message = await rpcResponse(response, id);

    if (message.id !== id || !message.result) {
      throw new Error(`MCP ${method}: ${message.error?.message ?? "missing matching result"}`);
    }

    return message.result;
  };

  const close = async () => {
    if (!headers.has("mcp-session-id")) return;

    const response = await fetch(url, {
      method: "DELETE",
      headers,
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok && response.status !== 405)
      throw new Error("MCP DELETE: HTTP " + response.status);
    await response.body?.cancel();
  };

  try {
    const initialized = await request("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "verify-component", version: "1" },
    });

    if (!initialized?.protocolVersion)
      throw new Error("MCP initialize did not negotiate a protocol");
    headers.set("mcp-protocol-version", initialized.protocolVersion);
    await request("notifications/initialized", undefined, true);
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }

  return {
    async call<T extends object>(name: ReadTool, args: ReadArguments = {}): Promise<T> {
      const response = await request("tools/call", { name, arguments: args });
      const value = response?.structuredContent?.result;

      if (!value || response.isError) {
        throw new Error(
          name +
            ": " +
            (response?.content?.map((block) => block.text).join("\n") || "missing result"),
        );
      }

      // SAFETY: T describes the selected read tool's result in the pinned DevTools protocol.
      return value as T;
    },
    close,
  };
}

export async function withMcp<T>(
  port: number,
  use: (client: Awaited<ReturnType<typeof connectMcp>>) => Promise<T>,
) {
  const client = await connectMcp(port);

  try {
    return await use(client);
  } finally {
    await client.close();
  }
}

export async function waitForSessions(port: number, pageSessions: () => string[]) {
  return withMcp(port, async (client) => {
    const deadline = Date.now() + 10_000;
    let matchedSince: number | undefined;
    let previous = "";

    do {
      const expected = pageSessions();
      const sessions = await client.call<Session[]>("list_sessions");

      const connected = new Set(
        sessions.filter(({ connected }) => connected).map(({ session }) => session),
      );

      const key = JSON.stringify(expected);

      if (
        expected.length &&
        key === JSON.stringify(pageSessions()) &&
        expected.every((id) => connected.has(id))
      ) {
        if (key !== previous || matchedSince === undefined) matchedSince = Date.now();

        if (Date.now() - matchedSince >= 1000) return expected;
      } else {
        matchedSince = undefined;
      }

      previous = key;
      await setTimeout(100);
    } while (Date.now() < deadline);

    throw new Error(
      "DevTools sessions for this page did not connect and stabilize. Page roots: " +
        (pageSessions().join(", ") || "none advertised"),
    );
  });
}
