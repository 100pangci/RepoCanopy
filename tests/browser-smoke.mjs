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
  channel: process.env.CHROMIUM_PATH ? undefined : "chromium",
  ignoreDefaultArgs: ["--disable-extensions"],
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: [
    "--no-sandbox",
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
  await page.locator(".rc-toolbar select").waitFor({ timeout: 30000 });
  await page.locator(".rc-toolbar select").selectOption("personal");
  await page
    .locator(".rc-tree")
    .getByText("Beta", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(await page.locator(".rc-tree .rc-card").count(), 3);
  assert.equal(
    await page
      .locator("#user-repositories-list ul")
      .evaluate((e) => getComputedStyle(e).display === "none"),
    true,
  );
  page.once("dialog", (d) => d.accept("Projects"));
  await page.getByRole("button", { name: "New folder", exact: true }).click();
  await page
    .locator(".rc-folder summary")
    .filter({ hasText: "Projects" })
    .waitFor();
  const card = page
    .locator(".rc-card")
    .filter({ has: page.getByText("Alpha", { exact: true }) });
  page.once("dialog", (d) => d.accept("1"));
  await card.getByRole("button", { name: "Move", exact: true }).click();
  assert.equal(
    await page
      .locator(".rc-folder")
      .filter({ has: page.locator("summary").filter({ hasText: "Projects" }) })
      .getByText("Alpha", { exact: true })
      .count(),
    1,
  );
  await page.locator(".rc-menu summary").click();
  page.once("dialog", (d) => d.accept());
  await page.locator(".rc-menu select").selectOption("public", { force: true });
  await page.getByRole("button", { name: "JSON / Publish" }).click();
  await page.waitForFunction(() =>
    document.querySelector(".rc-root textarea")?.value.includes("Alpha"),
  );
  assert.equal(
    JSON.parse(await page.locator(".rc-root textarea").inputValue()).folders[0]
      .repositories[0],
    "Alpha",
  );
  await page.locator(".rc-toolbar select").selectOption("original");
  assert.equal(
    await page
      .locator("#user-repositories-list ul")
      .evaluate((e) => getComputedStyle(e).display === "none"),
    false,
  );
  await page.goto("https://github.com/orgs/acme/repositories");
  await page.locator(".rc-toolbar select").waitFor({ timeout: 30000 });
  await page.locator(".rc-toolbar select").selectOption("personal");
  await page
    .locator(".rc-tree")
    .getByText("Beta", { exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(await page.locator(".rc-tree .rc-card").count(), 3);
  console.log(
    "Chromium extension smoke passed (mock GitHub personal + organization pages, pagination, editing, export, original list)",
  );
} finally {
  await context.close();
  await rm(profile, { recursive: true, force: true });
}
