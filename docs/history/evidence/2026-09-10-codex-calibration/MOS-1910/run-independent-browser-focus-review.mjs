#!/usr/bin/env node
/**
 * Independent, Chromium-only review of MOS-1910's candidate worktree.
 * This is browser focus evidence; it does not observe or infer AT speech.
 */
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const target = "/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10";
const output = resolve(dirname(new URL(import.meta.url).pathname), "independent-browser-focus-review.json");
const port = 10023;
const require = createRequire(import.meta.url);
const { chromium } = require("/Users/shrinivas.shah/goat/packages/a11y-verify/node_modules/playwright");

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function waitForServer(url, child) {
  let lastError = "not attempted";
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`storybook exited early: ${child.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await sleep(1_000);
  }
  throw new Error(`storybook did not become ready: ${lastError}`);
}

async function activeId(page) {
  return page.evaluate(() => {
    const active = document.activeElement;
    return {
      id: active?.id || null,
      ariaLabel: active?.getAttribute("aria-label") || null,
      tagName: active?.tagName || null,
    };
  });
}

async function run() {
  const storybook = spawn(
    "pnpm",
    ["--filter", "@simpleview/sv-mosaic-storybook", "exec", "storybook", "dev", "-p", String(port), "--no-open"],
    { cwd: target, stdio: ["ignore", "pipe", "pipe"] },
  );
  let serverLog = "";
  storybook.stdout.on("data", (chunk) => { serverLog += String(chunk); });
  storybook.stderr.on("data", (chunk) => { serverLog += String(chunk); });
  const browser = await chromium.launch({ headless: true });
  const results = [];
  const validators = `http://127.0.0.1:${port}/iframe.html?id=components-form--validators&viewMode=story`;
  const quickSubmit = `http://127.0.0.1:${port}/iframe.html?id=components-form--quick-submit&viewMode=story`;

  const record = async (name, check) => {
    try {
      const observation = await check();
      results.push({ name, status: "PASS", observation });
    } catch (error) {
      results.push({ name, status: "FAIL", error: error instanceof Error ? error.stack : String(error) });
    }
  };

  try {
    await waitForServer(validators, storybook);

    await record("Required first invalid receives focus", async () => {
      const page = await browser.newPage();
      try {
        await page.goto(validators);
        const save = page.locator('button[aria-label="Save"]');
        await save.focus();
        await save.press("Enter");
        await page.locator("#required-input").waitFor({ state: "attached" });
        await page.waitForFunction(() => document.activeElement?.id === "required-input");
        return { activeElement: await activeId(page) };
      } finally { await page.close(); }
    });

    await record("Email becomes first invalid and repeated submit refocuses it", async () => {
      const page = await browser.newPage();
      try {
        await page.goto(validators);
        await page.locator("#required-input").fill("ok");
        await page.locator("#email-input").fill("bad");
        const save = page.locator('button[aria-label="Save"]');
        await save.focus();
        await save.press("Enter");
        await page.waitForFunction(() => document.activeElement?.id === "email-input");
        const first = await activeId(page);
        await save.focus();
        await save.press("Enter");
        await page.waitForFunction(() => document.activeElement?.id === "email-input");
        return { firstSubmit: first, repeatedSubmit: await activeId(page) };
      } finally { await page.close(); }
    });

    await record("Later validation does not steal focus", async () => {
      const page = await browser.newPage();
      try {
        await page.goto(validators);
        const save = page.locator('button[aria-label="Save"]');
        await save.focus();
        await save.press("Enter");
        await page.waitForFunction(() => document.activeElement?.id === "required-input");
        await page.locator("#email-input").fill("bad");
        await page.locator("#slow-input").focus();
        await page.waitForFunction(() => document.querySelector("#email-input")?.getAttribute("aria-invalid") === "true");
        await sleep(100);
        const activeElement = await activeId(page);
        if (activeElement.id !== "slow-input") throw new Error(`focus moved to ${JSON.stringify(activeElement)}`);
        return { activeElement, emailInvalid: true };
      } finally { await page.close(); }
    });

    await record("QuickSubmit valid native submit does not create error focus", async () => {
      const page = await browser.newPage();
      try {
        let dialogSeen = false;
        page.on("dialog", async (dialog) => {
          dialogSeen = true;
          await dialog.dismiss();
        });
        await page.goto(quickSubmit);
        const save = page.locator('button[aria-label="Save"]');
        await save.focus();
        await save.press("Enter");
        await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Save");
        if (!dialogSeen) throw new Error("QuickSubmit did not reach its success handler");
        return { activeElement: await activeId(page), dialogSeen };
      } finally { await page.close(); }
    });
  } finally {
    await browser.close();
    if (storybook.exitCode === null) {
      storybook.kill("SIGTERM");
      await new Promise((resolveExit) => storybook.once("exit", resolveExit));
    }
    await mkdir(dirname(output), { recursive: true });
    await writeFile(output, `${JSON.stringify({
      runAt: new Date().toISOString(),
      browser: "Chromium via Playwright",
      target,
      candidateCommit: "e10c23e44689e1bc4ca47f35518df485ec8df584",
      stories: { validators, quickSubmit },
      results,
      limitation: "This probe observes DOM focus only. It neither runs Safari/VoiceOver nor establishes screen-reader speech or general WCAG conformance.",
      storybookLogTail: serverLog.slice(-4000),
    }, null, 2)}\n`);
  }
  if (results.some((result) => result.status !== "PASS")) process.exitCode = 1;
}

await run();
