import { assert, expect, it, vi } from "@effect/vitest";
import { calendar } from "@fridgedoor/calendar/testing";
import { Predicate } from "effect";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { request } from "node:http";
import { createConnection, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const host = "127.0.0.1";

const shutdownDeadline = 9000;

/** Effect exits with this code when a signal interrupts the main fiber. */
const interruptedExitCode = 130;

const freePort = async () => {
  const reservation = createServer();
  await once(reservation.listen(0, host), "listening");

  try {
    const address = reservation.address();

    if (address === null || Predicate.isString(address)) throw new Error("Expected a TCP address");

    return address.port;
  } finally {
    await once(reservation.close(), "close");
  }
};

const waitForListenerToClose = (port: number) =>
  vi.waitFor(async () => {
    const socket = createConnection({ host, port });

    try {
      await expect(once(socket, "connect")).rejects.toMatchObject({ code: "ECONNREFUSED" });
    } finally {
      socket.destroy();
    }
  }, shutdownDeadline);

it("drains an active request and exits before Docker's deadline with a live change stream", async () => {
  const port = await freePort();
  const directory = await mkdtemp(join(tmpdir(), "fridgedoor-shutdown-"));
  const connections = new AbortController();
  const signal = AbortSignal.any([connections.signal, AbortSignal.timeout(30_000)]);
  const origin = `http://${host}:${port}`;

  const server = spawn(
    process.execPath,
    [fileURLToPath(new URL("../../src/node/main.ts", import.meta.url))],
    {
      env: {
        PORT: String(port),
        DATABASE_URL: join(directory, "household.db"),
        NODE_ENV: "test",
        FRIDGEDOOR_DEMO_DATA: "false",
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

  let logs = "";
  server.stdout.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  server.stderr.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
  });
  server.on("error", (error) => {
    logs += error.message;
  });
  const closed = new Promise<void>((resolve) => server.once("close", () => resolve()));

  try {
    await vi.waitFor(async () => {
      const health = await fetch(`${origin}/api/health`, {
        signal,
        headers: { connection: "close" },
      });

      await health.text();
      assert.equal(health.status, 200);
    }, 15_000);

    const changes = await fetch(`${origin}/api/changes`, { signal });
    assert.equal(changes.status, 200);
    assert.match(changes.headers.get("content-type") ?? "", /^text\/event-stream\b/);
    const reader = changes.body?.pipeThrough(new TextDecoderStream()).getReader();
    assert.isDefined(reader);
    let event = "";

    while (!event.includes("\n\n")) {
      const chunk = await reader.read();
      assert.isFalse(chunk.done, "The stream closed before its first event");
      event += chunk.value;
    }

    assert.include(event, 'data: "ready"\n\n');

    const body = JSON.stringify({ value: calendar(), source: "local", ownerId: null });

    const createCalendar = request(`${origin}/api/calendars`, {
      method: "POST",
      agent: false,
      signal,
      headers: {
        expect: "100-continue",
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      },
    });

    const completed = new Promise<number | undefined>((resolve, reject) => {
      createCalendar.once("error", reject);
      createCalendar.once("response", (response) => {
        response.once("error", reject);
        response.once("end", () => resolve(response.statusCode));
        response.resume();
      });
    });

    const shutdown = async () => {
      const continued = once(createCalendar, "continue", { signal });
      createCalendar.flushHeaders();
      await continued;

      assert.isTrue(server.kill("SIGTERM"));
      const exited = once(server, "exit", { signal: AbortSignal.timeout(shutdownDeadline) });

      const sent = waitForListenerToClose(port).then(() => {
        createCalendar.end(body);
      });

      const [exit] = await Promise.all([exited, sent]);
      assert.deepEqual(exit, [interruptedExitCode, null]);
    };

    const [status] = await Promise.all([completed, shutdown()]);
    assert.equal(status, 201);
  } catch (cause) {
    throw new Error(`Node server shutdown check failed. Server output:\n${logs}`, { cause });
  } finally {
    connections.abort();

    if (server.exitCode === null && server.signalCode === null) server.kill("SIGKILL");
    await closed;
    await rm(directory, { recursive: true, force: true });
  }
}, 40_000);
