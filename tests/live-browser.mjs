// Real, anonymous GitHub acceptance. No intercepted requests, credentials,
// cookies, tokens, private data, or GitHub writes. Screenshots are public only.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { chromium } from "playwright";

const profile = await mkdtemp(tmpdir() + "/repocanopy-live-");
const extension = resolve("dist/chromium");
const output = resolve("test-results/live");
await mkdir(output, { recursive: true });
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  locale: "en-US",
  channel: process.env.CHROMIUM_PATH ? undefined : "chromium",
  executablePath: process.env.CHROMIUM_PATH || undefined,
  ignoreDefaultArgs: ["--disable-extensions"],
  args: [
    "--no-sandbox",
    "--disable-extensions-except=" + extension,
    "--load-extension=" + extension,
  ],
  viewport: { width: 1440, height: 1000 },
});
const page = context.pages()[0] || (await context.newPage());
const personal = "https://github.com/100pangci?tab=repositories";
const org = "https://github.com/orgs/github/repositories";
async function open(url) {
  const response = await page.goto(url, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  assert.ok(response?.ok(), "Live GitHub failed: " + response?.status());
  await page
    .locator("[data-repocanopy]")
    .waitFor({ state: "attached", timeout: 30000 });
  assert.equal(await page.locator("[data-repocanopy]").count(), 1);
  assert.ok(
    await page.evaluate(
      () => !document.querySelector('meta[name="user-login"]')?.content,
    ),
  );
}
try {
  await open(personal);
  await page.locator(".rc-root[data-grouped=true]").waitFor({ timeout: 30000 });
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".rc-repo-item").length > 30 &&
      !document.querySelector(".rc-status")?.textContent.includes("Loading") &&
      !document.querySelector(".rc-status")?.textContent.includes("incomplete"),
    {},
    { timeout: 60000 },
  );
  const initial = await page.locator(".rc-repo-item").count();
  assert.ok(
    initial > 0,
    "Live public layout should contain actual repositories",
  );
  await page.screenshot({ path: resolve(output, "personal-light.png") });
  await page.locator(".rc-header summary").click();
  await page.locator('[data-rc-action="layout-original"]').click();
  assert.equal(
    await page.locator(".rc-root").getAttribute("data-grouped"),
    "false",
  );
  assert.ok((await page.locator("#user-repositories-list li").count()) > 0);
  await page.locator(".rc-header summary").click();
  await page.locator('[data-rc-action="layout-published"]').click();
  await page.locator(".rc-root[data-grouped=true]").waitFor();
  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.screenshot({
    path: resolve(output, "personal-narrow-dark-preference.png"),
  });
  await open(org);
  await page.screenshot({ path: resolve(output, "organization.png") });
  await page.goBack({ waitUntil: "domcontentloaded" });
  await page
    .locator("[data-repocanopy]")
    .waitFor({ state: "attached", timeout: 30000 });
  assert.equal(await page.locator("[data-repocanopy]").count(), 1);
  await page.goForward({ waitUntil: "domcontentloaded" });
  await page
    .locator("[data-repocanopy]")
    .waitFor({ state: "attached", timeout: 30000 });
  assert.equal(await page.locator("[data-repocanopy]").count(), 1);
  console.log(
    "Live anonymous Chromium: personal public grouping, original list, narrow viewport, organization, back/forward passed.",
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
