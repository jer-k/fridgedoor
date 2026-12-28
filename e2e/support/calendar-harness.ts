import { test as base } from "./browser-test.ts";
import { Schema } from "effect";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  actions,
  type Action,
  type Provider,
} from "../../apps/server/test/calendar-harness/scenario.ts";
import { withIsolatedHouseholdDatabase } from "./isolated-household.ts";

const Ready = Schema.Struct({
  port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 })),
  credential: Schema.optionalKey(Schema.String),
});

const Inventory = Schema.Struct({
  committed: Schema.Int,
  attempts: Schema.Int,
  titles: Schema.Array(Schema.String),
});

const ValidatorReport = Schema.Struct({ validators: Schema.Array(Schema.NullOr(Schema.String)) });

const readMessage = Schema.decodeUnknownSync(
  Schema.Union([Ready, Inventory, ValidatorReport, Schema.Literals(actions)]),
);

const isReady = Schema.is(Ready);

const isValidatorReport = Schema.is(ValidatorReport);

export interface Harness {
  readonly origin: string;
  readonly credential: string | undefined;
  readonly apply: (
    action: Exclude<Action, "inventory" | "read-validators" | "restart" | "verify">,
  ) => Promise<void>;
  readonly readValidators: () => Promise<ReadonlyArray<string | null>>;
  readonly pinGoogle: (pin: Readonly<Record<string, string>>) => Promise<void>;
  readonly inventory: () => Promise<typeof Inventory.Type>;
  readonly restart: () => Promise<void>;
  readonly restartForVerification: () => Promise<void>;
}

function postgresUrl() {
  const port = process.env["CALENDAR_HARNESS_POSTGRES_PORT"];

  if (port === undefined) return undefined;

  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65_535) {
    throw new Error("CALENDAR_HARNESS_POSTGRES_PORT must be a local PostgreSQL port");
  }

  return `postgresql://fridgedoor_calendar_test@127.0.0.1:${port}/postgres`;
}

async function runHousehold(
  databaseUrl: string,
  provider: Provider,
  use: (harness: Harness) => Promise<void>,
) {
  const child = spawn(process.execPath, ["apps/server/test/calendar-harness/server.ts"], {
    env: { NODE_ENV: "test", DATABASE_URL: databaseUrl, CALENDAR_FIXTURE: provider },
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });

  const closed = once(child, "close");

  const nextMessage = async () => {
    const signal = AbortSignal.timeout(8_000);

    return Promise.race([
      once(child, "message", { signal }).then(([message]) => readMessage(message)),
      closed.then(([code, reason]) => {
        throw new Error(`Calendar household exited (${code ?? reason})`);
      }),
    ]);
  };

  try {
    const ready = async (message: ReturnType<typeof nextMessage>) => {
      const value = await message;

      if (!isReady(value)) throw new Error("Expected a calendar household port");
      const { port, credential } = value;
      const origin = `http://127.0.0.1:${port}`;

      const response = await fetch(`${origin}/api/health`, {
        redirect: "error",
        signal: AbortSignal.timeout(2_000),
      });

      if (!response.ok) throw new Error(`Calendar household health returned ${response.status}`);

      return { origin, credential };
    };

    const send = (action: Action) => {
      const response = nextMessage();
      child.send(action);

      return response;
    };

    let household = await ready(nextMessage());
    await use({
      get origin() {
        return household.origin;
      },
      get credential() {
        return household.credential;
      },
      apply: async (action) => {
        if ((await send(action)) !== action) throw new Error(`Unexpected response to ${action}`);
      },
      readValidators: async () => {
        const value = await send("read-validators");

        if (!isValidatorReport(value)) throw new Error("Expected ICS validator observations");

        return value.validators;
      },
      pinGoogle: async (pin) => {
        const message = nextMessage();
        child.send({ pin: JSON.stringify(pin) });
        household = await ready(message);
      },
      inventory: async () => Schema.decodeUnknownSync(Inventory)(await send("inventory")),
      restartForVerification: async () => {
        household = await ready(send("verify"));
      },
      restart: async () => {
        household = await ready(send("restart"));
      },
    });
  } finally {
    child.kill("SIGTERM");
    const deadline = setTimeout(() => child.kill("SIGKILL"), 3000);

    try {
      await closed;
    } finally {
      clearTimeout(deadline);
    }
  }
}

export const test = base.extend<{ calendarHarness: Harness; provider: Provider }>({
  provider: ["google", { option: true }],
  calendarHarness: async ({ provider }, use, info) => {
    const pgUrl = postgresUrl();
    info.annotations.push({
      type: "database",
      description: pgUrl === undefined ? "SQLite" : "Postgres",
    });
    const directory = await mkdtemp(join(tmpdir(), "fridgedoor-calendar-"));

    try {
      await withIsolatedHouseholdDatabase(pgUrl, join(directory, "household.sqlite"), (url) =>
        runHousehold(url, provider, use),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
});
