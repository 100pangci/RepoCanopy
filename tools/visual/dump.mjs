// Dump a live GitHub subtree and its computed style for selector design.
// usage: node tools/visual/dump.mjs <url> <selector> [waitMs]
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, goto, OUT, slug } from "./_browser.mjs";

const [url, selector = "main", waitArg] = process.argv.slice(2);
if (!url) {
  console.error("usage: node tools/visual/dump.mjs <url> [selector] [waitMs]");
  process.exit(1);
}
const wait = Number(waitArg || 3000);

const context = await launch({ headless: true });
const page = context.pages()[0] || (await context.newPage());
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
try {
  await goto(page, url, wait);
  // Scroll to trigger lazy rendering of long/React lists.
  const collected = await page.evaluate(async (sel) => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    window.scrollTo(0, document.body.scrollHeight);
    await sleep(1200);
    window.scrollTo(0, 0);
    await sleep(600);
    const el = document.querySelector(sel);
    const roots = [
      "[data-testid]",
      "main li",
      "main [role=row]",
      "main [role=listitem]",
      ".Box-row",
    ];
    const counts = Object.fromEntries(
      roots.map((s) => [s, document.querySelectorAll(s).length]),
    );
    const testids = [
      ...new Set(
        [...document.querySelectorAll("[data-testid]")].map((e) =>
          e.getAttribute("data-testid"),
        ),
      ),
    ].slice(0, 200);
    const links = [...document.querySelectorAll("main a[href]")]
      .slice(0, 60)
      .map((a) => ({
        href: a.getAttribute("href"),
        text: (a.textContent || "").trim().slice(0, 60),
        cls: typeof a.className === "string" ? a.className : "",
        testid: a.getAttribute("data-testid"),
      }));
    const svgs = [...document.querySelectorAll("main svg.octicon")]
      .slice(0, 40)
      .map((s) => ({
        cls: s.getAttribute("class"),
        width: s.getAttribute("width"),
        height: s.getAttribute("height"),
        viewBox: s.getAttribute("viewBox"),
        html: s.outerHTML,
      }));
    return {
      found: !!el,
      html: el ? el.outerHTML.slice(0, 200000) : null,
      counts,
      testids,
      links,
      svgs,
      title: document.title,
      url: location.href,
      h1: document.querySelector("main h1")?.textContent?.trim(),
    };
  }, selector);
  const dir = join(OUT, "dump");
  await mkdir(dir, { recursive: true });
  const base = join(dir, slug(url));
  await writeFile(
    base + ".json",
    JSON.stringify({ ...collected, consoleErrors }, null, 2),
  );
  await page.screenshot({ path: base + ".png", fullPage: false });
  console.log(
    "saved",
    base,
    "counts",
    collected.counts,
    "found",
    collected.found,
  );
  if (collected.found)
    console.log(collected.html.slice(0, 1200).replace(/\s+/g, " "));
} finally {
  await context.close();
}
