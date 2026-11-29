#!/usr/bin/env node
import { basename, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Json, JsonObject } from "effect/Schema";
import {
  browserFile,
  commandArgs,
  failCli,
  getInstance,
  integer,
  isAlive,
  outputPath,
  readJson,
  required,
  sameProcess,
  writeJson,
} from "./common.ts";
import type { BrowserRecord, Instance } from "./common.ts";
import { withMcp } from "./mcp.ts";
import type { connectMcp, Session } from "./mcp.ts";

type Client = Awaited<ReturnType<typeof connectMcp>>;

interface InstanceRow {
  instance: number;
  path: string;
  mounted: number;
  unmounted?: number;
}

interface EntryRow {
  seq: number;
  tag: string;
  label: string;
  causedBy?: number;
}

interface Entries {
  total: number;
  rows: EntryRow[];
}

interface EntryFrame extends JsonObject {
  events: ReadonlyArray<JsonObject>;
}

interface Expectation {
  name: string;
  value: Json;
}

function openCase(instance: Instance) {
  const browser = readJson<BrowserRecord>(browserFile);

  if (
    !browser ||
    !isAlive(browser) ||
    !browser.runDir ||
    !sameProcess(browser.instance, instance) ||
    !browser.sessions.length
  )
    return undefined;

  return browser;
}

function splitField(field: string, option: string) {
  const match = /^([^=]+)=(.*)$/su.exec(field);

  if (!match?.[1] || match[2] === undefined) throw new Error(`Expected ${option} name=value`);
  const [, name, raw] = match;

  return { name, raw };
}

function parseField(field: string) {
  const { name, raw } = splitField(field, "--field");

  if (raw === "true" || raw === "false") return { name, value: raw === "true" };

  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/iu.test(raw) && Number.isFinite(Number(raw))) {
    return { name, value: Number(raw) };
  }

  if (raw.startsWith('"') && raw.endsWith('"')) {
    const value: string = JSON.parse(raw);

    return { name, value };
  }

  return { name, value: raw };
}

function parseExpectation(field: string, option: string): Expectation {
  const { name, raw } = splitField(field, option);

  if (name.split(".").includes("")) throw new Error(`Expected a dotted path in ${option} ${name}`);

  try {
    return { name, value: JSON.parse(raw) };
  } catch {
    if (/^\s*[[{"]/u.test(raw)) throw new Error(`Invalid JSON for ${option} ${name}: ${raw}`);

    return { name, value: raw };
  }
}

function valueAt(value: Json | undefined, path: string): Json | undefined {
  for (const key of path.split(".")) {
    if (!(value instanceof Object)) return undefined;
    value = Object.entries<Json>(value).find(([name]) => name === key)?.[1];
  }

  return value;
}

function mismatches(result: JsonObject, scope: string, checks: Expectation[]) {
  return checks.flatMap(({ name, value }) => {
    const path = scope + "." + name;
    const found = valueAt(result, path);

    return isDeepStrictEqual(found, value)
      ? []
      : [
          `${path} expected ${JSON.stringify(value)}, found ${JSON.stringify(found) ?? "<missing>"}`,
        ];
  });
}

function eventMismatches(frame: EntryFrame, fields: string[]) {
  const byTag = new Map<string, Expectation[]>();

  for (const field of fields) {
    const { name, value } = parseExpectation(field, "--event");
    const dot = name.indexOf(".");

    if (dot < 1) throw new Error("Expected --event Tag.field=value");
    const tag = name.slice(0, dot);
    const check = { name: name.slice(dot + 1), value };
    const checks = byTag.get(tag);

    if (checks) checks.push(check);
    else byTag.set(tag, [check]);
  }

  const errors = [];

  for (const [tag, checks] of byTag) {
    const matching = (frame.events ?? []).filter((event) => isDeepStrictEqual(event["_tag"], tag));
    const attempts = matching.map((event) => mismatches({ [tag]: event }, tag, checks));

    if (attempts.some((attempt) => attempt.length === 0)) continue;

    if (attempts.length) errors.push(...attempts.flat());
    else errors.push(`event expected ${tag}, found ${JSON.stringify(frame.events ?? [])}`);
  }

  return errors;
}

async function* entryRows(client: Client, session: string | undefined, after: number, at?: number) {
  for (;;) {
    const { rows } = await client.call<Entries>("list_entries", { session, limit: 100, after });

    for (const row of rows) {
      if (at !== undefined && row.seq > at) return;
      yield row;
    }

    const last = rows.at(-1)?.seq;

    if (last === undefined || rows.length < 100 || last === at) return;
    after = last;
  }
}

async function caused(client: Client, session: string | undefined, seq: number, tag: string) {
  const chain = new Set([seq]);
  const labels = new Set<string>();

  for await (const row of entryRows(client, session, seq)) {
    if (row.causedBy === undefined || !chain.has(row.causedBy)) continue;

    if (row.tag === tag || (row.tag === "Update" && row.label === tag)) return row;
    chain.add(row.seq);
    labels.add(row.label);
  }

  throw new Error(
    `Entry #${seq} expected a descendant tagged ${tag}, found ${[...labels].join(", ") || "none"}`,
  );
}

async function instanceAtPath(
  client: Client,
  session: string | undefined,
  path: string,
  at: number | undefined,
) {
  const instances = await client.call<InstanceRow[]>("list_instances", { session });

  const active = instances.filter((row) => mountedAt(row, at));

  const matches = active.filter((row) => row.path === path);
  const match = matches[0];

  if (matches.length !== 1 || !match) {
    throw new Error(
      `Expected one instance at ${path}${at === undefined ? "" : ` at #${at}`}, found ${matches.length}. ` +
        `Available instances: ${active.map((row) => `${row.path} (#${row.instance})`).join(", ") || "none"}`,
    );
  }

  return match.instance;
}

function mountedAt({ mounted, unmounted }: InstanceRow, at: number | undefined) {
  if (at === undefined) return unmounted === undefined;

  return mounted <= at && (unmounted === undefined || at < unmounted);
}

async function capture(client: Client, browser: BrowserRecord, dir: string, runDir: string) {
  const sessions = await client.call<Session[]>("list_sessions");
  const selected = sessions.filter(({ session }) => browser.sessions.includes(session));

  if (selected.length !== browser.sessions.length || selected.some(({ connected }) => !connected)) {
    throw new Error("Expected connected DevTools sessions for " + browser.caseId);
  }

  for (const [index, session] of selected.entries()) {
    const at = session.last;

    if (at === undefined) throw new Error("No entries to capture for session " + session.session);

    const instances = await client.call<InstanceRow[]>("list_instances", {
      session: session.session,
    });

    const rows = [];

    for await (const row of entryRows(client, session.session, -1, at)) rows.push(row);

    const states = [];

    for (const item of instances.filter((row) => mountedAt(row, at))) {
      states.push(
        await client.call("get_state", { session: session.session, instance: item.instance, at }),
      );
    }

    const base = selected.length === 1 ? dir : join(dir, "session-" + index);

    writeJson(outputPath(join(base, "entries.json"), runDir), rows);
    writeJson(outputPath(join(base, "instances.json"), runDir), instances);
    writeJson(outputPath(join(base, "states.json"), runDir), states);
  }

  writeJson(outputPath(join(dir, "sessions.json"), runDir), selected);
}

const commonOptions = ["json", "out", "session"];

const commandOptions: ReadonlyMap<string, readonly string[]> = new Map([
  ["sessions", ["json", "out"]],
  ["instances", commonOptions],
  ["entries", [...commonOptions, "instance", "tag", "field", "first", "seq"]],
  ["caused", [...commonOptions, "tag", "seq"]],
  ["entry", commonOptions],
  ["expect-entry", [...commonOptions, "message", "event"]],
  ["chain", commonOptions],
  ["state", [...commonOptions, "at"]],
  ["expect-state", [...commonOptions, "at", "instance", "path", "model", "props"]],
  ["diff", commonOptions],
  ["count", commonOptions],
  ["find", commonOptions],
  ["capture", ["out"]],
]);

async function main() {
  const [command = "", ...args] = process.argv.slice(2);
  const accepted = commandOptions.get(command);

  if (!accepted)
    throw new Error("Expected a log.ts command: " + [...commandOptions.keys()].join(", "));

  const { values, positionals } = commandArgs(
    command,
    args,
    {
      json: { type: "boolean" },
      out: { type: "string" },
      session: { type: "string" },
      instance: { type: "string" },
      tag: { type: "string" },
      field: { type: "string" },
      at: { type: "string" },
      first: { type: "boolean" },
      seq: { type: "boolean" },
      path: { type: "string" },
      message: { type: "string", multiple: true, default: [] },
      event: { type: "string", multiple: true, default: [] },
      model: { type: "string", multiple: true, default: [] },
      props: { type: "string", multiple: true, default: [] },
    },
    accepted,
  );

  const [arg] = positionals;

  const hasArgument =
    command === "chain" ||
    command === "state" ||
    command === "diff" ||
    command === "entry" ||
    command === "expect-entry" ||
    command === "caused" ||
    command === "find";

  if (positionals.length !== Number(hasArgument)) {
    throw new Error(`${command} expects ${hasArgument ? "one" : "no"} positional argument(s)`);
  }

  if (values.seq && command !== "caused" && !(command === "entries" && values.first)) {
    throw new Error("--seq requires caused or entries --first");
  }

  const instance = getInstance();
  const browser = openCase(instance);
  const runDir = browser?.runDir ?? undefined;
  const destination = () => (values.out === undefined ? undefined : outputPath(values.out, runDir));
  const asserting = command === "expect-entry" || command === "expect-state";

  destination();

  if (!browser && (asserting || command === "capture")) {
    throw new Error("Open a workbench case before running " + command + ".");
  }

  if (browser && values.session !== undefined && !browser.sessions.includes(values.session)) {
    throw new Error(
      `Session ${values.session} does not belong to the open case ${browser.caseId}. Allowed sessions: ${browser.sessions.join(", ")}`,
    );
  }

  await withMcp(instance.devtoolsPort, async (client) => {
    if (command === "capture") {
      if (!browser || !runDir) throw new Error("Open a workbench case before capturing.");
      const dir = required(destination(), "--out <dir>");
      await capture(client, browser, dir, runDir);
      console.log("Captured DevTools evidence in " + dir);

      return;
    }

    const session = values.session ?? browser?.sessions[0];

    if (
      command !== "sessions" &&
      values.session === undefined &&
      browser &&
      browser.sessions.length > 1
    ) {
      throw new Error("Multiple roots are connected. Select --session from log.ts sessions.");
    }

    if (asserting) {
      const sessions = await client.call<Session[]>("list_sessions");

      if (!sessions.some((item) => item.session === session && item.connected)) {
        throw new Error(
          `DevTools session ${session} for the open case is disconnected. Open the case again.`,
        );
      }
    }

    const seq = () => integer(required(arg, "an entry number"), "entry");

    const instanceNumber = () =>
      values.instance === undefined ? undefined : integer(values.instance, "--instance");

    const at = () => (values.at === undefined ? undefined : integer(values.at, "--at"));
    let result: object;
    let selected: EntryRow | undefined;
    let assertion: (() => string) | undefined;

    switch (command) {
      case "sessions":
        result = await client.call<Session[]>("list_sessions");
        break;
      case "instances":
        result = await client.call("list_instances", { session });
        break;
      case "entries": {
        const field = values.field === undefined ? undefined : parseField(values.field);

        const entries = await client.call<Entries>("list_entries", {
          session,
          instance: instanceNumber(),
          tag: values.tag,
          field,
          after: values.first ? -1 : undefined,
          limit: values.first ? 1 : undefined,
        });

        if (values.first) {
          selected = entries.rows[0];

          if (!selected) {
            const filters = args.length ? ` for ${args.join(" ")}` : "";

            throw new Error(`Expected a matching entry${filters}, found none`);
          }
        }

        result = selected ?? entries;
        break;
      }

      case "caused":
        selected = await caused(client, session, seq(), required(values.tag, "--tag"));
        result = selected;
        break;
      case "entry":
        result = await client.call("get_entry", { session, seq: seq() });
        break;
      case "expect-entry": {
        const number = seq();
        const message = values.message.map((field) => parseExpectation(field, "--message"));

        if (!message.length && !values.event.length) {
          throw new Error("Expected at least one --message or --event assertion");
        }

        const frame = await client.call<EntryFrame>("get_entry", { session, seq: number });
        result = frame;
        assertion = () =>
          assert(`entry #${number}`, [
            ...mismatches(frame, "message", message),
            ...eventMismatches(frame, values.event),
          ]);
        break;
      }

      case "chain":
        result = await client.call("get_chain", { session, seq: seq() });
        break;
      case "state":
        result = await client.call("get_state", {
          session,
          instance: integer(required(arg, "an instance number"), "instance"),
          at: at(),
        });
        break;
      case "expect-state": {
        const model = values.model.map((field) => parseExpectation(field, "--model"));
        const props = values.props.map((field) => parseExpectation(field, "--props"));

        if (!model.length && !props.length) {
          throw new Error("Expected at least one --model or --props assertion");
        }

        if ((values.path === undefined) === (values.instance === undefined)) {
          throw new Error("Expected exactly one of --path or --instance");
        }

        const checkpoint = at();

        if (checkpoint !== undefined) {
          await client.call("get_entry", { session, seq: checkpoint });
        }

        const number =
          values.path === undefined
            ? instanceNumber()
            : await instanceAtPath(client, session, values.path, checkpoint);

        const state = await client.call<JsonObject>("get_state", {
          session,
          instance: number,
          at: checkpoint,
        });

        if (checkpoint !== undefined && state["unmounted"] !== undefined) {
          throw new Error(
            `Instance #${number} was ${state["unmounted"]} and is inactive at #${checkpoint}.`,
          );
        }

        result = state;
        assertion = () =>
          assert(`state ${state["path"]} (#${number}) at #${state["at"]}`, [
            ...mismatches(state, "model", model),
            ...mismatches(state, "props", props),
          ]);
        break;
      }

      case "diff":
        result = await client.call("diff_state", { session, seq: seq() });
        break;
      case "count":
        result = await client.call("count_entries", { session });
        break;
      case "find":
        result = await client.call("find_instances", { session, selector: arg });
        break;
      default:
        throw new Error(
          "Expected log.ts sessions, instances, entries, caused, entry, expect-entry, chain, state, expect-state, diff, count, find, or capture",
        );
    }

    const dest = destination();

    if (dest) writeJson(dest, result);

    const passed = assertion?.();

    if (values.seq && selected) console.log(selected.seq);
    else if (values.json || (!dest && !passed)) console.log(JSON.stringify(result, null, 2));
    else if (passed) console.log(dest ? `${passed}. Wrote ${dest}` : passed);
    else if (dest) console.log(`Wrote ${basename(dest)} to ${dest}`);
  });
}

function assert(label: string, errors: string[]) {
  if (errors.length) throw new Error(`FAIL ${label}: ${errors.join("; ")}`);

  return `PASS ${label}`;
}

await main().catch(failCli);
