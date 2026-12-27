import { expect, it } from "@effect/vitest";
import { Schema } from "effect";
import { fork } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { fileURLToPath } from "node:url";

const parsePort = Schema.decodeUnknownSync(
  Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })),
);

it("closes a household with a live stream and starts with a fresh database", async () => {
  const worker = fork(
    fileURLToPath(new URL("./isolated-household-server.ts", import.meta.url)),
    ["--repeat"],
    {
      execArgv: [],

      env: {
        NODE_ENV: "test",
        FRIDGEDOOR_ADMIN_DEMO: "false",
        FRIDGEDOOR_DEMO_DATA: "false",
      },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );

  const closed = once(worker, "close");
  const signal = AbortSignal.timeout(8000);

  const ask = async (command: string) => {
    const reply = once(worker, "message", { signal });

    worker.send(command);

    const [message] = await reply;

    return message;
  };

  try {
    const port = parsePort(await ask(":memory:"));
    const base = `http://127.0.0.1:${port}`;
    const response = await fetch(`${base}/api/changes`, { signal });
    const reader = response.body?.getReader();
    const ready = await reader?.read();

    expect(new TextDecoder().decode(ready?.value)).toContain("ready");

    const member = await fetch(`${base}/api/members`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: "member", name: "Temporary member", colour: "#295284" }),
      signal,
    });

    expect(member.status).toBe(201);
    await member.arrayBuffer();
    expect(await ask("stop")).toBe("stopped");

    const socket = connect({ host: "127.0.0.1", port });

    try {
      await expect(once(socket, "connect", { signal })).rejects.toMatchObject({
        code: "ECONNREFUSED",
      });
    } finally {
      socket.destroy();
    }

    const nextPort = parsePort(await ask(":memory:"));
    const members = await fetch(`http://127.0.0.1:${nextPort}/api/members`, { signal });

    expect(members.ok).toBe(true);
    expect(await members.json()).toEqual([]);
    expect(await ask("stop")).toBe("stopped");
  } finally {
    worker.kill("SIGKILL");
    await closed;
  }
}, 10_000);
