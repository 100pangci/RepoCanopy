import assert from "node:assert/strict";
import { resolve } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const profile = await mkdtemp(tmpdir() + "/repocanopy-");
const extension = resolve("dist/chromium");
const context = await chromium.launchPersistentContext(profile, {
  headless: true,
  locale: "en-US",
  channel: process.env.CHROMIUM_PATH ? undefined : "chromium",
  ignoreDefaultArgs: ["--disable-extensions"],
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    "--no-sandbox",
    "--lang=en-US",
    "--disable-extensions-except=" + extension,
    "--load-extension=" + extension,
  ],
});
const fixture = (owner, page = 1, org = false) =>
  `<!doctype html><html><head><meta name="user-login" content="viewer"></head><body><main><div id="${org ? "org-repositories" : "user-repositories-list"}"><ul>${(page === 1 ? ["Alpha", "Private"] : ["Beta"]).map((name) => `<li><h3><a itemprop="name codeRepository" href="/${owner}/${name}">${name}</a></h3><span class="Label">${name === "Private" ? "Private" : "Public"}</span><p>Repository description</p></li>`).join("")}</ul>${page === 1 ? '<div class="pagination"><a rel="next" href="?' + (org ? "" : "tab=repositories&") + 'page=2">Next</a></div>' : ""}</div></main></body></html>`;
try {
  await context.route("https://github.com/**", async (route) => {
    const u = new URL(route.request().url());
    const p = u.pathname.split("/").filter(Boolean),
      org = p[0] === "orgs";
    await route.fulfill({
      status: 200,
      contentType: "text/html",
      body: fixture(
        org ? p[1] : p[0],
        Number(u.searchParams.get("page") || 1),
        org,
      ),
    });
  });
  await context.route("https://api.github.com/**", (route) => {
    const url = new URL(route.request().url());
    const headers = {
      "access-control-allow-origin": "*",
      "content-type": "application/json",
    };
    if (url.pathname === "/users/alice/repos")
      return route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify(
          ["Alpha", "Beta"].map((name) => ({
            name,
            private: false,
            visibility: "public",
            owner: { login: "alice" },
          })),
        ),
      });
    return route.fulfill({ status: 404, headers, body: "" });
  });
  const page = context.pages()[0] || (await context.newPage());
  await page.goto("https://github.com/alice?tab=repositories");
  await page.locator(".rc-root .rc-header summary").waitFor({ timeout: 30000 });
  const openHeaderMenu = async () => {
    await page.locator(".rc-root .rc-header summary").click();
  };
  const menuAction = async (action) => {
    await page
      .locator(`.rc-root .rc-header [data-rc-action="${action}"]`)
      .click();
  };
  await openHeaderMenu();
  await menuAction("edit-folders");
  await page
    .locator(".rc-tree")
    .getByText("Beta", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(await page.locator(".rc-tree .rc-repo-item").count(), 3);
  assert.equal(
    await page
      .locator("#user-repositories-list")
      .evaluate((e) => getComputedStyle(e).display === "none"),
    true,
  );
  await page.locator('[data-rc-action="new-folder"]').click();
  await page.locator(".rc-dialog input").fill("Projects");
  await page.locator(".rc-dialog .btn-primary").click();
  await page
    .locator(".rc-folder-head")
    .filter({ hasText: "Projects" })
    .waitFor();
  const alpha = page.locator(".rc-repo-item").filter({ hasText: "Alpha" });
  await alpha.locator(".rc-repo-gutter summary").click();
  await alpha.locator('[data-rc-action="move-repo"]').click();
  await page
    .locator(".rc-dialog")
    .getByRole("option")
    .filter({ hasText: "Projects" })
    .click();
  await page.locator(".rc-dialog .btn-primary").click();
  const projects = page
    .locator(".rc-folder")
    .filter({ has: page.locator(".rc-folder-name", { hasText: "Projects" }) });
  await projects.getByText("Alpha", { exact: true }).waitFor();
  await projects.locator(".rc-folder-actions summary").click();
  await projects.locator('[data-rc-action="visibility-public"]').click();
  await page.locator(".rc-dialog .btn-primary").click();
  await openHeaderMenu();
  await menuAction("advanced-settings");
  await page.waitForFunction(() =>
    document.querySelector(".rc-json")?.value.includes("Alpha"),
  );
  assert.ok(
    JSON.parse(await page.locator(".rc-json").inputValue()).folders.some(
      (folder) => folder.name === "Projects",
    ),
  );
  await page.locator(".rc-dialog .rc-dialog-footer button").last().click();
  await openHeaderMenu();
  await menuAction("layout-original");
  assert.equal(
    await page
      .locator("#user-repositories-list")
      .evaluate((e) => getComputedStyle(e).display === "none"),
    false,
  );
  await page.goto("https://github.com/orgs/acme/repositories");
  await page.locator(".rc-root .rc-header summary").waitFor({ timeout: 30000 });
  await page.locator(".rc-root .rc-header summary").click();
  await page
    .locator('.rc-root .rc-header [data-rc-action="edit-folders"]')
    .click();
  await page
    .locator(".rc-tree")
    .getByText("Beta", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(await page.locator(".rc-tree .rc-repo-item").count(), 3);
  console.log(
    "Chromium extension smoke passed (mock GitHub personal + organization pages, pagination, editing, export, original list)",
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
