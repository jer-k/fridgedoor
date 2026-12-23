import { Schema } from "effect";
import { spawn } from "node:child_process";
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { Job } from "./config.ts";
import { failedReport, hardTimeout, readReport, type Report } from "./report.ts";

const isJob = Schema.is(Job);

function runJob(job: Job): Promise<Report> {
  const start = performance.now();

  return new Promise((resolve) => {
    const worker = spawn(
      process.execPath,
      [fileURLToPath(new URL("./worker.ts", import.meta.url)), job],
      {
        env: { HOME: userInfo().homedir, PATH: "/usr/bin:/bin" },
        stdio: ["ignore", "ignore", "ignore", "ipc"],
      },
    );

    let report: Report | undefined;
    const elapsed = () => performance.now() - start;

    const timer = setTimeout(() => {
      worker.kill("SIGKILL");
      worker.channel?.unref();
      worker.unref();
      resolve(failedReport(job, "deadline", elapsed()));
    }, hardTimeout);

    worker.on("message", (message) => {
      try {
        const result = readReport(message);

        if (result.job === job) report = result;
      } catch {
        report = undefined;
      }
    });

    worker.once("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 && report ? report : failedReport(job, "cleanup", elapsed()));
    });

    worker.once("error", () => {
      clearTimeout(timer);
      resolve(failedReport(job, "configuration", elapsed()));
    });
  });
}

async function main() {
  const job = process.argv[2];

  if (process.argv.length !== 3 || !isJob(job)) return failedReport(null, "invocation", 0);

  try {
    return await runJob(job);
  } catch {
    return failedReport(job, "configuration", 0);
  }
}

const report = await main();

process.stdout.write(`${JSON.stringify(report)}\n`);

process.exitCode = report.status === "passed" ? 0 : 1;
