#!/usr/bin/env node
import { chromium, expect } from "@playwright/test";
import { parseArgs } from "node:util";
import { failCli, getInstance, workbenchUrl } from "./common.ts";

export async function listCases() {
  const instance = getInstance();
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage();
    await page.goto(workbenchUrl(instance.port) + "?bare");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: "Workbench", exact: true })).toBeVisible({
      timeout: 30_000,
    });
    const failures = await main.locator("pre").allTextContents();

    if (failures.length) throw new Error("Workbench case imports failed:\n" + failures.join("\n"));
    const cases = await main.getByRole("link").allTextContents();

    if (!cases.length) throw new Error("Expected at least one workbench case. Found none.");

    return cases;
  } finally {
    await browser.close();
  }
}

async function main() {
  const { values } = parseArgs({ options: { json: { type: "boolean" } } });
  const cases = await listCases();
  console.log(values.json ? JSON.stringify(cases, null, 2) : cases.join("\n"));
}

if (import.meta.main) await main().catch(failCli);
