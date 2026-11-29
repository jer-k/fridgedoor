#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  browserFile,
  detached,
  errorMessage,
  failCli,
  git,
  instanceFile,
  integer,
  isAlive,
  processTree,
  readJson,
  removeRecord,
  retry,
  root,
  scratch,
  terminate,
  withLifecycleLock,
  workbenchUrl,
  writeJson,
} from "./common.ts";
import type { BrowserRecord, Instance } from "./common.ts";
import { withMcp } from "./mcp.ts";
import type { Session } from "./mcp.ts";

const reservedPorts = new Set([3000, 3100, 4173, 4174, 4774, 4775, 5173]);

function parsePort(value: string, name: string) {
  const port = integer(value, name);

  if (port < 1024 || port > 65535 || reservedPorts.has(port)) {
    throw new Error(`Expected an unreserved port in 1024–65535 for ${name}. Found ${port}`);
  }

  return port;
}

function listeners(port: number) {
  return execFileSync("ss", ["-H", "-ltnp", "sport", "=", ":" + port], { encoding: "utf8" }).trim();
}

function verifyListener(port: number, pid: number) {
  const rows = listeners(port);

  if (!rows || rows.split("\n").some((line) => !line.includes(`pid=${pid},`))) {
    throw new Error(`Port ${port} should listen on PID ${pid}. Found ${rows || "no listener"}`);
  }

  return `port ${port}, PID ${pid}`;
}

async function verifyWorkbench(instance: Instance) {
  const url = workbenchUrl(instance.port);
  const response = await fetch(url, { signal: AbortSignal.timeout(5000) });

  if (!response.ok || !(await response.text()).includes("<title>Workbench</title>")) {
    throw new Error(
      `Expected the Workbench at ${url}. Found HTTP ${response.status} or unexpected HTML`,
    );
  }

  return url;
}

async function stop(instance: Instance) {
  await terminate(processTree(instance));
  removeRecord(instanceFile, instance);
}

async function launch(port: number, devtoolsPort: number) {
  const recorded = readJson<Instance>(instanceFile);

  if (recorded && isAlive(recorded))
    throw new Error("Verify instance already running on PID " + recorded.pid);

  if (port === devtoolsPort) throw new Error("Workbench and DevTools require different ports");

  for (const selected of [port, devtoolsPort]) {
    if (listeners(selected)) throw new Error("Port is already in use: " + selected);
  }

  const startedAt = new Date().toISOString();
  const logPath = join(scratch, "vite-" + startedAt.replaceAll(":", "-") + ".log");
  const cwd = join(root, "apps/web");
  const sha = git("rev-parse", "HEAD");

  const identity = await detached(
    join(cwd, "node_modules/vite/bin/vite.js"),
    ["--host", "127.0.0.1", "--port", String(port), "--strictPort", "--mode", "verify"],
    cwd,
    logPath,
    { ...process.env, VERIFY_DEVTOOLS_PORT: String(devtoolsPort) },
  );

  const instance = { ...identity, port, devtoolsPort, sha, startedAt, logPath };

  try {
    writeJson(instanceFile, instance);
    await retry(async () => {
      if (!isAlive(instance)) throw new Error("Vite exited");
      verifyListener(port, instance.pid);
      verifyListener(devtoolsPort, instance.pid);
      await verifyWorkbench(instance);
      await withMcp(devtoolsPort, (client) => client.call("list_sessions"));
    }, 20_000);
    console.log(`Ready: ${workbenchUrl(port)} and MCP port ${devtoolsPort} (PID ${instance.pid})`);
    console.log("Vite log: " + logPath);
  } catch (error) {
    await stop(instance);
    throw new Error(`Launch failed: ${errorMessage(error)}. See ${logPath}`);
  }
}

async function doctor() {
  const instance = readJson<Instance>(instanceFile);

  if (!instance) throw new Error("FAIL instance record: missing " + instanceFile);

  const check = async (name: string, verify: () => string | Promise<string>) => {
    try {
      console.log(`PASS ${name}: ${await verify()}`);
    } catch (error) {
      console.error(`FAIL ${name}: ${errorMessage(error)}`);
      process.exitCode = 1;
    }
  };

  await check("process", () => {
    if (!isAlive(instance)) throw new Error("Recorded PID is no longer owned by this instance");

    return "PID " + instance.pid;
  });
  await check("Workbench listener", () => verifyListener(instance.port, instance.pid));
  await check("DevTools listener", () => verifyListener(instance.devtoolsPort, instance.pid));
  const head = git("rev-parse", "HEAD");

  if (head === instance.sha) console.log("PASS HEAD: " + head);
  else console.warn(`WARN HEAD changed: launched at ${instance.sha}, current HEAD is ${head}`);

  if (git("status", "--porcelain")) console.warn("WARN working tree has uncommitted changes");
  await check("Workbench HTTP", () => verifyWorkbench(instance));
  await check("DevTools MCP", async () => {
    const sessions = await withMcp(instance.devtoolsPort, (client) =>
      client.call<Session[]>("list_sessions"),
    );

    const browser = readJson<BrowserRecord>(browserFile);

    if (
      browser?.caseId &&
      browser.instance.pid === instance.pid &&
      browser.instance.startTicks === instance.startTicks
    ) {
      const connected = new Set(sessions.flatMap((item) => (item.connected ? [item.session] : [])));

      if (!browser.sessions.length || !browser.sessions.every((id) => connected.has(id))) {
        throw new Error(`expected connected session(s) for ${browser.caseId}`);
      }

      return `list_sessions answered, ${browser.caseId} connected`;
    }

    return "list_sessions answered, open a case to check its connection";
  });
}

async function main() {
  const [command, ...args] = process.argv.slice(2);

  if (command === "launch") {
    const { values } = parseArgs({
      args,
      options: {
        port: { type: "string", default: "5180" },
        "devtools-port": { type: "string", default: "4776" },
      },
    });

    await withLifecycleLock(() =>
      launch(
        parsePort(values.port, "--port"),
        parsePort(values["devtools-port"], "--devtools-port"),
      ),
    );

    return;
  }

  if (args.length) throw new Error("Unexpected arguments: " + args.join(" "));

  if (command === "doctor") return doctor();

  if (command === "stop") {
    await withLifecycleLock(async () => {
      const instance = readJson<Instance>(instanceFile);

      if (!instance) {
        console.log("Verify instance already stopped");

        return;
      }

      await stop(instance);
      console.log("Verify instance stopped (PID " + instance.pid + ")");
      console.log(
        `Check listeners with ss -H -ltnp 'sport = :${instance.port} or sport = :${instance.devtoolsPort}'`,
      );
    });

    return;
  }

  throw new Error("Expected instance.ts launch, doctor, or stop");
}

await main().catch(failCli);
