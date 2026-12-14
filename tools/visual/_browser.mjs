// Shared real-browser helpers for visual development.
// The profile directory holds a normal browser profile that the user signs
// into manually. RepoCanopy never reads, exports or records its credentials.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";

const require = createRequire(import.meta.url);
export const { chromium } = require("playwright");

export const ROOT = resolve(import.meta.dirname, "../..");
export const PROFILE = resolve(ROOT, ".local/browser-profile");
export const OUT = resolve(ROOT, ".local/visual");

export async function launch({ extension = null, headless = true } = {}) {
  await mkdir(PROFILE, { recursive: true });
  await mkdir(OUT, { recursive: true });
  const args = ["--no-first-run", "--no-default-browser-check"];
  if (extension) {
    args.push(
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
    );
  }
  const context = await chromium.launchPersistentContext(PROFILE, {
    headless,
    channel: "chromium",
    viewport: { width: 1440, height: 1100 },
    deviceScaleFactor: 1,
    locale: "en-US",
    colorScheme: "light",
    bypassCSP: true,
    args,
  });
  return context;
}

export async function goto(page, url, wait = 2500) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page
    .waitForLoadState("networkidle", { timeout: 30000 })
    .catch(() => {});
  await page.waitForTimeout(wait);
}

export const slug = (url) =>
  url
    .replace(/^https?:\/\//, "")
    .replace(/[^a-z0-9._-]+/gi, "_")
    .replace(/_+$/, "")
    .slice(0, 120);
