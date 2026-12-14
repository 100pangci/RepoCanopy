// Measure computed styles of real GitHub elements and candidate native classes.
// usage: node tools/visual/styles.mjs <url>
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { launch, goto, OUT, slug } from "./_browser.mjs";

const url = process.argv[2];
if (!url) {
  console.error("usage: node tools/visual/styles.mjs <url>");
  process.exit(1);
}

const dark = process.argv.includes("--dark");
const selectors = [
  '[data-testid="directory-content"] table',
  '[data-testid="directory-content"] thead tr',
  '[data-testid="directory-content"] thead th',
  '[data-testid="directory-content"] tbody tr.react-directory-row',
  '[data-testid="directory-content"] tbody tr.react-directory-row td',
  '[data-testid="directory-content"] .react-directory-filename-column',
  '[data-testid="directory-content"] .react-directory-truncate',
  '[data-testid="directory-content"] td.react-directory-row-name-cell-large-screen',
  '[data-testid="directory-content"] a.Link--primary',
  '[data-testid="directory-content"] svg.icon-directory',
  "#user-repositories-list > ul > li",
  "#user-repositories-list > ul > li h3 a",
  '#user-repositories-list [itemprop="description"]',
  "#user-repositories-list .Label",
  '#user-repositories-list a[href$="/stargazers"]',
  "#user-repositories-list .f6, #user-repositories-list .text-small",
  "#user-repositories-list a.muted-link, #user-repositories-list .Link--muted",
  '[data-listview-component="items-list"] > li',
  "[data-listview-item-title-container] a",
  "[data-listview-item-visibility-label]",
  'main input[type="search"], main input[role="combobox"]',
  '[data-listview-component="items-list"] details, [data-listview-component="items-list"] [class*="Footer"]',
];

const context = await launch({ headless: true });
const page = context.pages()[0] || (await context.newPage());
try {
  await goto(page, url, 3500);
  if (dark) {
    await page.evaluate(() => {
      document.documentElement.setAttribute("data-color-mode", "dark");
      document.documentElement.setAttribute("data-dark-theme", "dark");
    });
    await page.waitForTimeout(500);
  }
  const measured = await page.evaluate((selectors) => {
    const read = (el) => {
      if (!el) return null;
      const s = getComputedStyle(el);
      const pick = [
        "display",
        "position",
        "boxSizing",
        "width",
        "height",
        "minHeight",
        "padding",
        "margin",
        "border",
        "borderTop",
        "borderBottom",
        "borderRadius",
        "backgroundColor",
        "backgroundImage",
        "boxShadow",
        "color",
        "fontFamily",
        "fontSize",
        "fontWeight",
        "lineHeight",
        "letterSpacing",
        "gap",
        "rowGap",
        "columnGap",
        "alignItems",
        "justifyContent",
        "overflow",
        "textDecoration",
        "outline",
        "cursor",
        "flexDirection",
        "opacity",
      ];
      const out = {};
      for (const k of pick) out[k] = s[k];
      out.rect = el.getBoundingClientRect().toJSON();
      return out;
    };
    const result = {};
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      result[selector] = el
        ? { ...read(el), cls: el.className, tag: el.tagName }
        : null;
    }
    const host = document.createElement("div");
    host.style.cssText = "position:fixed;left:-9999px;top:0;width:600px";
    host.innerHTML = `
      <button class="btn">btn</button>
      <button class="btn btn-sm">btn btn-sm</button>
      <button class="Button Button--secondary Button--small">Button small</button>
      <button class="Button Button--primary Button--medium">Button primary</button>
      <span class="Label">Label</span>
      <span class="Label Label--secondary">Label2</span>
      <div class="Box"><div class="Box-row">Box row</div></div>
      <span class="text-bold color-fg-muted">muted bold</span>
      <a class="Link--primary" href="#">Link primary</a>
      <input class="form-control" type="text" value="input">
      <details class="dropdown"><summary class="btn">menu</summary><div class="dropdown-menu">item</div></details>
      <div class="Counter">3</div>
      <span class="color-bg-subtle">bg subtle</span>
      <div class="flash">flash</div>
    `;
    document.body.append(host);
    const classes = [...host.children].map((el) => ({
      tag: el.tagName,
      cls: el.className,
      style: read(el),
    }));
    const vars = {};
    const cs = getComputedStyle(document.documentElement);
    for (let i = 0; i < cs.length; i++) {
      const n = cs[i];
      if (!n.startsWith("--")) continue;
      if (
        /Color|font|size|space|radius|border|shadow|weight|outline|control|button|focus|accent|fg|bg/i.test(
          n,
        )
      )
        vars[n] = cs.getPropertyValue(n).trim();
    }
    host.remove();
    return { result, classes, vars };
  }, selectors);
  const hover = {};
  for (const selector of selectors.slice(0, 14)) {
    const locator = page.locator(selector).first();
    if ((await locator.count()) === 0) continue;
    try {
      await locator.hover({ timeout: 3000 });
      await page.waitForTimeout(150);
      hover[selector] = await locator.evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          backgroundColor: s.backgroundColor,
          color: s.color,
          textDecoration: s.textDecoration,
          borderColor: s.borderColor,
          outline: s.outline,
          boxShadow: s.boxShadow,
        };
      });
    } catch {
      hover[selector] = { error: "hover failed" };
    }
  }
  const dir = join(OUT, "styles");
  await mkdir(dir, { recursive: true });
  const base = join(dir, slug(url) + (dark ? "-dark" : ""));
  await writeFile(base + ".json", JSON.stringify({ measured, hover }, null, 2));
  console.log("saved", base);
  console.log(JSON.stringify(measured.result, null, 1).slice(0, 12000));
  console.log("--- candidate classes ---");
  console.log(JSON.stringify(measured.classes, null, 1).slice(0, 8000));
} finally {
  await context.close();
}
