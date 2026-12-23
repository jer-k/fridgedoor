import { expect, it } from "@effect/vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("../../public/push-worker.js", import.meta.url), "utf8");

type Wake =
  | { data: { json: () => { kind: string } } }
  | { notification: { data: string; close: () => void } };

type Handler = (event: Wake & { waitUntil: (work: Promise<unknown>) => void }) => void;

type Call = string | (NotificationOptions & { title: string });

const fixture = () => {
  const handlers = new Map<string, Handler>();
  const calls: Call[] = [];

  const record = (value: Call) => {
    calls.push(value);

    return Promise.resolve();
  };

  runInNewContext(source, {
    URL,
    self: {
      location: { origin: "https://home.example" },
      addEventListener: (name: string, listener: Handler) => handlers.set(name, listener),
      registration: {
        showNotification: (title: string, options: NotificationOptions) =>
          record({ title, ...options }),
      },
      clients: {
        matchAll: async () => [
          { url: "https://home.example/tasks", focus: () => record("focused") },
        ],
        openWindow: record,
      },
    },
  });

  const dispatch = async (name: string, event: Wake) => {
    const pending: Promise<unknown>[] = [];
    handlers.get(name)?.({ ...event, waitUntil: (work: Promise<unknown>) => pending.push(work) });
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
  };

  return { dispatch, calls };
};

it("ignores private and unrecognized payload fields and always shows a generic notification", async () => {
  const { dispatch, calls } = fixture();
  await dispatch("push", {
    data: { json: () => ({ kind: "tasks", title: "Private name", url: "https://example.com/" }) },
  });
  await dispatch("push", { data: { json: () => JSON.parse("invalid") } });
  expect(calls).toEqual([
    {
      title: "Fridgedoor",
      body: "A chore is due.",
      icon: "/icons/fridgedoor-192.png",
      tag: "fridgedoor-tasks",
      data: "tasks",
    },
    {
      title: "Fridgedoor",
      body: "You have reminders to check.",
      icon: "/icons/fridgedoor-192.png",
      tag: "fridgedoor-reminders",
      data: "reminders",
    },
  ]);
});

it("focuses an existing matching page and only opens known household destinations", async () => {
  const { dispatch, calls } = fixture();

  for (const data of ["tasks", "calendar", "test", "https://example.com/"]) {
    await dispatch("notificationclick", {
      notification: { data, close: () => calls.push("closed") },
    });
  }

  expect(calls).toEqual([
    "closed",
    "focused",
    "closed",
    "https://home.example/calendar",
    "closed",
    "https://home.example/settings",
    "closed",
    "https://home.example/today",
  ]);
});
