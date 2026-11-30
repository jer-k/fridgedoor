import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout } from "node:timers/promises";
import { parseArgs } from "node:util";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));

export const scratch = join(root, ".verify");

export const instanceFile = join(scratch, "instance.json");

export const browserFile = join(scratch, "browser.json");

export interface ProcessIdentity {
  pid: number;
  startTicks: string;
}

export interface Instance extends ProcessIdentity {
  port: number;
  devtoolsPort: number;
  sha: string;
  startedAt: string;
  logPath: string;
}

export interface BrowserRecord extends ProcessIdentity {
  socket: string;
  instance: ProcessIdentity;
  caseId: string | null;
  sessions: string[];
  runDir: string | null;
}

export function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

export function writeJson<T extends object>(path: string, data: T) {
  mkdirSync(dirname(path), { recursive: true });
  const temporary = path + "." + process.pid + ".tmp";
  writeFileSync(temporary, JSON.stringify(data, null, 2) + "\n", { mode: 0o600, flag: "wx" });
  renameSync(temporary, path);
}

function processStart(pid: number, detached = false) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return undefined;

  try {
    const stat = readFileSync("/proc/" + pid + "/stat", "utf8");
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");

    if (fields[0] === "Z" || (detached && fields[2] !== String(pid))) return undefined;

    return fields[19];
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

export function isAlive(identity: ProcessIdentity) {
  const started = processStart(identity.pid);

  return started !== undefined && started === identity.startTicks;
}

export function sameProcess(record: ProcessIdentity | undefined, identity: ProcessIdentity) {
  return record?.pid === identity.pid && record.startTicks === identity.startTicks;
}

export function removeRecord(path: string, identity: ProcessIdentity) {
  if (sameProcess(readJson<ProcessIdentity>(path), identity)) rmSync(path, { force: true });
}

/** The kernel releases this checkout's lock when the last owner FD closes, including on death. */
export async function withLifecycleLock<T>(operation: () => Promise<T>) {
  mkdirSync(scratch, { recursive: true });
  const fd = openSync(join(scratch, "lifecycle.lock"), "a", 0o600);

  try {
    execFileSync("flock", ["--exclusive", "--timeout", "60", "3"], {
      stdio: ["ignore", "ignore", "pipe", fd],
    });

    return await operation();
  } finally {
    closeSync(fd);
  }
}

/** Include detached descendants such as Playwright's Chromium process. */
export function processTree(identity: ProcessIdentity): ProcessIdentity[] {
  if (!isAlive(identity)) return [];
  const rows = execFileSync("ps", ["-eo", "pid=,ppid=,pgid="], { encoding: "utf8" }).trim();
  const processes = rows.split("\n").map((row) => row.trim().split(/\s+/u).map(Number));

  if (!isAlive(identity)) return [];

  const seen = new Set([identity.pid]);

  for (const pid of seen) {
    for (const [child, parent, group] of processes) {
      if (child !== undefined && (parent === pid || group === identity.pid)) seen.add(child);
    }
  }

  return [
    identity,
    ...[...seen].slice(1).flatMap((pid) => {
      const startTicks = processStart(pid);

      return startTicks === undefined ? [] : [{ pid, startTicks }];
    }),
  ];
}

export function waitForExit(processes: ProcessIdentity[], timeout: number) {
  return retry(async () => {
    const live = processes.filter(isAlive);

    if (live.length)
      throw new Error("Processes still running: " + live.map(({ pid }) => pid).join(", "));
  }, timeout);
}

export async function terminate(processes: ProcessIdentity[]) {
  const signal = (name: NodeJS.Signals) => {
    for (const identity of processes) {
      if (!isAlive(identity)) continue;

      try {
        process.kill(identity.pid, name);
      } catch (error) {
        if (!(error instanceof Error && "code" in error && error.code === "ESRCH")) throw error;
      }
    }
  };

  signal("SIGTERM");

  try {
    await waitForExit(processes, 3000);
  } catch {
    signal("SIGKILL");
    await waitForExit(processes, 5000);
  }
}

export async function detached(
  script: string,
  args: string[],
  cwd: string,
  log: string,
  env = process.env,
) {
  mkdirSync(dirname(log), { recursive: true });
  const fd = openSync(log, "a", 0o600);

  try {
    const child = spawn(process.execPath, [script, ...args], {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", fd, fd],
    });

    await new Promise<void>((ready, fail) => {
      child.once("spawn", ready);
      child.once("error", fail);
    });
    child.unref();
    const pid = child.pid;
    const startTicks = pid === undefined ? undefined : processStart(pid, true);

    if (pid === undefined || startTicks === undefined)
      throw new Error("Process exited. See " + log);

    return { pid, startTicks };
  } finally {
    closeSync(fd);
  }
}

export async function retry<T>(attempt: () => Promise<T>, timeout: number): Promise<T> {
  const deadline = Date.now() + timeout;

  for (;;) {
    try {
      return await attempt();
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await setTimeout(200);
    }
  }
}

export function getInstance() {
  const instance = readJson<Instance>(instanceFile);

  if (!instance || !isAlive(instance))
    throw new Error("No running verify instance. Run instance.ts launch.");

  return instance;
}

export function openCase(instance: Instance) {
  const browser = readJson<BrowserRecord>(browserFile);

  if (
    !browser?.caseId ||
    !browser.runDir ||
    !browser.sessions.length ||
    !isAlive(browser) ||
    !sameProcess(browser.instance, instance)
  )
    return undefined;

  return { ...browser, caseId: browser.caseId, runDir: browser.runDir };
}

export const workbenchUrl = (port: number) => `http://127.0.0.1:${port}/__workbench/`;

export function caseSegments(caseId: string) {
  const parts = caseId.split("/");

  if (
    parts.length !== 2 ||
    parts.some((part) => !part || part === "." || part === ".." || /[\\\0]/u.test(part))
  ) {
    throw new Error("Expected a Component/case ID. Found " + caseId);
  }

  return parts;
}

interface Viewport {
  name: string;
  width: number;
  height: number;
}

export function startRun(caseId: string, viewport: Viewport) {
  const timestamp = new Date().toISOString();
  const sha = git("rev-parse", "HEAD");
  const dirty = Boolean(git("status", "--porcelain"));
  const stamp = timestamp.replaceAll(":", "-");

  const dir = join(scratch, "runs", sha.slice(0, 8) + "-" + stamp, ...caseSegments(caseId));

  writeJson(join(dir, "run.json"), { sha, dirty, caseId, viewport, timestamp });

  return dir;
}

export function git(...args: string[]) {
  return execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: root,
    encoding: "utf8",
  }).trim();
}

export function required(value: string | undefined, name: string) {
  if (value === undefined) throw new Error("Expected " + name);

  return value;
}

export function integer(value: string, name: string) {
  const number = Number(value);

  if (!/^\d+$/u.test(value) || !Number.isSafeInteger(number)) {
    throw new Error("Expected a nonnegative integer for " + name + ". Found " + value);
  }

  return number;
}

export function outputPath(path: string, runDir?: string) {
  const reject = () =>
    new Error(
      `Rejected evidence path "${path}". Allowed root: ${runDir ?? "<none; open a workbench case first>"} (run.json and actions.jsonl are reserved).`,
    );

  if (!runDir || !path) throw reject();
  const target = resolve(runDir, path);

  const inside = (base: string, file: string) => {
    const name = relative(base, file);
    const segments = name.split(sep);

    return (
      name &&
      !isAbsolute(name) &&
      segments[0] !== ".." &&
      !segments.includes("run.json") &&
      !segments.includes("actions.jsonl")
    );
  };

  if (!inside(runDir, target)) throw reject();

  let existing = target;

  try {
    const allowed = realpathSync(runDir);

    if (allowed !== resolve(realpathSync(scratch), relative(scratch, runDir))) throw reject();

    for (;;) {
      const stat = lstatSync(existing, { throwIfNoEntry: false });

      if (stat) {
        if (existing === target && (stat.isSymbolicLink() || (stat.isFile() && stat.nlink > 1)))
          throw reject();
        const canonical = resolve(realpathSync(existing), relative(existing, target));

        if (!inside(allowed, canonical)) throw reject();

        return canonical;
      }

      existing = dirname(existing);
    }
  } catch {
    throw reject();
  }
}

type CliOptions = NonNullable<Parameters<typeof parseArgs>[0]>["options"];

export function commandArgs<const Options extends CliOptions>(
  command: string,
  args: string[],
  options: Options,
  accepted: readonly string[],
) {
  try {
    const parsed = parseArgs({ args, options, allowPositionals: true, tokens: true });

    const rejected = parsed.tokens.find(
      (token) => token.kind === "option" && !accepted.includes(token.name),
    );

    if (rejected?.kind === "option") throw new Error("Unsupported option " + rejected.rawName);

    return parsed;
  } catch (error) {
    throw new Error(
      `${command}: ${errorMessage(error)}. Accepted flags: ${accepted.map((name) => "--" + name).join(", ") || "none"}.`,
    );
  }
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function failCli(error: unknown) {
  console.error(errorMessage(error));
  process.exitCode = 1;
}
